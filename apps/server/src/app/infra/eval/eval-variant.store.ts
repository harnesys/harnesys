import { Injectable } from '@harnesys/brix';
import {
  type EvalPromotion,
  EvalPromotionSchema,
  type EvalVariant,
  EvalVariantPatchSchema,
  EvalVariantSchema,
  EvalVariantSnapshotSchema,
} from '@harnesys/contracts';
import type { Selectable } from 'kysely';
import { EvalLabValidation, EvalVariantNotFound } from '../../domain/eval/eval-lab.error.ts';
import {
  assertCanCreateVariant,
  assertCanDeleteVariant,
} from '../../domain/eval/eval-lab-policy.ts';
import { EvalVariantRepositoryPort } from '../../domain/eval/eval-lab-repository.port.ts';
import type {
  EvalPromotionInput,
  EvalVariantFilter,
  InsertEvalVariantInput,
} from '../../domain/eval/eval-variant.ts';
import { assertVariantSnapshotHash } from '../../domain/eval/eval-variant.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { readExecutorFor, writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { isUniqueViolation } from '../persistence/db-constraint.ts';
import { lockRow } from '../persistence/org-sql.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type {
  EvalPromotionsTable,
  EvalVariantsTable,
} from '../persistence/schema/org-db.eval-lab.ts';

type VariantRow = Selectable<EvalVariantsTable>;
type PromotionRow = Selectable<EvalPromotionsTable>;

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    throw new EvalLabValidation('variant_json_invalid');
  }
}

function variantFromRow(row: VariantRow): EvalVariant {
  const snapshotRaw = parseJson(row.snapshot_json);
  const snapshot = EvalVariantSnapshotSchema.safeParse(snapshotRaw);
  if (!snapshot.success) {
    throw new EvalLabValidation('variant_snapshot_invalid', { issues: snapshot.error.issues });
  }
  assertVariantSnapshotHash(snapshot.data, row.hash);
  let patch: unknown = null;
  if (row.patch_json !== null) {
    const patchParsed = EvalVariantPatchSchema.safeParse(parseJson(row.patch_json));
    if (!patchParsed.success) {
      throw new EvalLabValidation('variant_patch_invalid', { issues: patchParsed.error.issues });
    }
    patch = patchParsed.data;
  }
  const parsed = EvalVariantSchema.safeParse({
    id: row.id,
    orgId: row.org_id,
    name: row.name,
    hash: row.hash,
    sourceKind: row.source_kind,
    sourceAgentId: row.source_agent_id,
    baseVariantId: row.base_variant_id,
    patch,
    snapshot: snapshot.data,
    createdByUserId: row.created_by_user_id,
    createdAt: row.created_at,
  });
  if (!parsed.success) {
    throw new EvalLabValidation('variant_invalid', { issues: parsed.error.issues });
  }
  return parsed.data;
}

function promotionFromRow(row: PromotionRow): EvalPromotion {
  const parsed = EvalPromotionSchema.safeParse({
    id: row.id,
    orgId: row.org_id,
    variantId: row.variant_id,
    targetKind: row.target_kind,
    targetAgentId: row.target_agent_id,
    createdAgentId: row.created_agent_id,
    promotedByUserId: row.promoted_by_user_id,
    createdAt: row.created_at,
  });
  if (!parsed.success) {
    throw new EvalLabValidation('promotion_invalid', { issues: parsed.error.issues });
  }
  return parsed.data;
}

@Injectable()
export class EvalVariantStore extends EvalVariantRepositoryPort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
  ) {
    super();
  }

  override async list(orgId: string, filter?: EvalVariantFilter): Promise<EvalVariant[]> {
    const session = await this.provider.openOrg(orgId);
    let query = readExecutorFor(orgId, session)
      .selectFrom('eval_variants')
      .selectAll()
      .where('org_id', '=', orgId);
    if (filter?.sourceAgentId !== undefined) {
      query = query.where('source_agent_id', '=', filter.sourceAgentId);
    }
    if (filter?.sourceKind !== undefined) {
      query = query.where('source_kind', '=', filter.sourceKind);
    }
    const rows = await query.orderBy('created_at', 'desc').orderBy('id', 'desc').execute();
    return rows.map((row) => variantFromRow(row));
  }

  override async get(orgId: string, variantId: string): Promise<EvalVariant | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await readExecutorFor(orgId, session)
      .selectFrom('eval_variants')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', variantId)
      .executeTakeFirst();
    return row === undefined ? null : variantFromRow(row);
  }

  override async insert(orgId: string, input: InsertEvalVariantInput): Promise<EvalVariant> {
    assertCanCreateVariant({ name: input.name, patch: input.patch });
    const snapshot = EvalVariantSnapshotSchema.safeParse(input.snapshot);
    if (!snapshot.success) {
      throw new EvalLabValidation('variant_snapshot_invalid', { issues: snapshot.error.issues });
    }
    assertVariantSnapshotHash(snapshot.data, input.hash);
    const patchJson = input.patch === null ? null : JSON.stringify(input.patch);
    const snapshotJson = JSON.stringify(snapshot.data);
    try {
      return await this.transactions.runInTransaction(
        orgId,
        async () => {
          await this.provider.openOrg(orgId);
          const executor = writeExecutorFor(orgId);
          await executor
            .insertInto('eval_variants')
            .values({
              org_id: orgId,
              id: input.id,
              name: input.name,
              hash: input.hash,
              source_kind: input.sourceKind,
              source_agent_id: input.sourceAgentId,
              base_variant_id: input.baseVariantId,
              patch_json: patchJson,
              snapshot_json: snapshotJson,
              created_by_user_id: input.createdByUserId,
              created_at: input.createdAt,
            })
            .execute();
          return variantFromRow({
            org_id: orgId,
            id: input.id,
            name: input.name,
            hash: input.hash,
            source_kind: input.sourceKind,
            source_agent_id: input.sourceAgentId,
            base_variant_id: input.baseVariantId,
            patch_json: patchJson,
            snapshot_json: snapshotJson,
            created_by_user_id: input.createdByUserId,
            created_at: input.createdAt,
          });
        },
        'eval variant insert',
      );
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new EvalLabValidation('variant_conflict', { variantId: input.id });
      }
      throw error;
    }
  }

  override async delete(orgId: string, variantId: string): Promise<void> {
    await this.transactions.runInTransaction(
      orgId,
      async () => {
        const session = await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const existing = await lockRow(
          executor
            .selectFrom('eval_variants')
            .select('id')
            .where('org_id', '=', orgId)
            .where('id', '=', variantId),
          session,
        ).executeTakeFirst();
        if (existing === undefined) {
          throw new EvalVariantNotFound(variantId);
        }
        const participantReferences = await this.countReferencesWithin(executor, orgId, variantId);
        const baseVariantReferences = await this.countBaseVariantReferencesWithin(
          executor,
          orgId,
          variantId,
        );
        assertCanDeleteVariant(variantId, participantReferences + baseVariantReferences);
        await executor
          .deleteFrom('eval_variants')
          .where('org_id', '=', orgId)
          .where('id', '=', variantId)
          .execute();
      },
      'eval variant delete',
    );
  }

  override async countParticipantReferences(orgId: string, variantId: string): Promise<number> {
    const session = await this.provider.openOrg(orgId);
    return await this.countReferencesWithin(readExecutorFor(orgId, session), orgId, variantId);
  }

  override async countBaseVariantReferences(orgId: string, variantId: string): Promise<number> {
    const session = await this.provider.openOrg(orgId);
    return await this.countBaseVariantReferencesWithin(
      readExecutorFor(orgId, session),
      orgId,
      variantId,
    );
  }

  override async insertPromotion(orgId: string, input: EvalPromotionInput): Promise<void> {
    const parsed = EvalPromotionSchema.safeParse({
      id: input.id,
      orgId,
      variantId: input.variantId,
      targetKind: input.targetKind,
      targetAgentId: input.targetAgentId,
      createdAgentId: input.createdAgentId,
      promotedByUserId: input.promotedByUserId,
      createdAt: input.createdAt,
    });
    if (!parsed.success) {
      throw new EvalLabValidation('promotion_invalid', { issues: parsed.error.issues });
    }
    const promotion = parsed.data;
    await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        await executor
          .insertInto('eval_promotions')
          .values({
            org_id: orgId,
            id: promotion.id,
            variant_id: promotion.variantId,
            target_kind: promotion.targetKind,
            target_agent_id: promotion.targetAgentId,
            created_agent_id: promotion.createdAgentId,
            promoted_by_user_id: promotion.promotedByUserId,
            created_at: promotion.createdAt,
          })
          .execute();
      },
      'eval promotion insert',
    );
  }

  override async listPromotions(orgId: string, variantId?: string): Promise<EvalPromotion[]> {
    const session = await this.provider.openOrg(orgId);
    let query = readExecutorFor(orgId, session)
      .selectFrom('eval_promotions')
      .selectAll()
      .where('org_id', '=', orgId);
    if (variantId !== undefined) {
      query = query.where('variant_id', '=', variantId);
    }
    const rows = await query.orderBy('created_at', 'desc').orderBy('id', 'desc').execute();
    return rows.map((row) => promotionFromRow(row));
  }

  private async countReferencesWithin(
    executor: ReturnType<typeof readExecutorFor>,
    orgId: string,
    variantId: string,
  ): Promise<number> {
    const row = await executor
      .selectFrom('eval_participants')
      .select((eb) => eb.fn.countAll<number | string>().as('count'))
      .where('org_id', '=', orgId)
      .where('variant_id', '=', variantId)
      .executeTakeFirst();
    return Number(row?.count ?? 0);
  }

  private async countBaseVariantReferencesWithin(
    executor: ReturnType<typeof readExecutorFor>,
    orgId: string,
    variantId: string,
  ): Promise<number> {
    const row = await executor
      .selectFrom('eval_variants')
      .select((eb) => eb.fn.countAll<number | string>().as('count'))
      .where('org_id', '=', orgId)
      .where('base_variant_id', '=', variantId)
      .executeTakeFirst();
    return Number(row?.count ?? 0);
  }
}
