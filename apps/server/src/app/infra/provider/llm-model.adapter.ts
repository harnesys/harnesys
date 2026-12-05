import { Injectable } from '@harnesys/brix';
import type { Kysely, Selectable, Transaction } from 'kysely';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import {
  type LlmModel,
  type LlmModelInsert,
  type LlmModelPatch,
  LlmModelPort,
} from '../../domain/provider/llm-provider.port.ts';
import {
  ProviderConflictException,
  ProviderModelNotFoundException,
} from '../../domain/provider/provider.error.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { isDatabaseBusy, isUniqueViolation } from '../persistence/db-constraint.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { LlmModelsTable, OrgDB } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
type ModelRow = Selectable<LlmModelsTable>;

@Injectable()
export class LlmModelAdapter extends LlmModelPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  private readExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }

  async listByProvider(orgId: string, providerId: string): Promise<LlmModel[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readExecutor(orgId, session)
      .selectFrom('llm_models')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('provider_id', '=', providerId)
      .execute();
    return rows.map(toModel);
  }

  async findById(orgId: string, id: string): Promise<LlmModel | undefined> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.readExecutor(orgId, session)
      .selectFrom('llm_models')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .executeTakeFirst();
    return row === undefined ? undefined : toModel(row);
  }

  async findByProviderAndName(
    orgId: string,
    providerId: string,
    name: string,
  ): Promise<LlmModel | undefined> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.readExecutor(orgId, session)
      .selectFrom('llm_models')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('provider_id', '=', providerId)
      .where('name', '=', name)
      .executeTakeFirst();
    return row === undefined ? undefined : toModel(row);
  }

  async insert(orgId: string, rec: LlmModelInsert): Promise<LlmModel> {
    try {
      return await orgTransactions().runInTransaction(
        orgId,
        async () => {
          await this.provider.openOrg(orgId);
          const row = await writeExecutorFor(orgId)
            .insertInto('llm_models')
            .values({
              org_id: orgId,
              id: rec.id,
              provider_id: rec.providerId,
              name: rec.name,
              kind: rec.kind,
              metadata: JSON.stringify(rec.metadata ?? {}),
              created_at: rec.createdAt,
              updated_at: rec.updatedAt,
            })
            .returningAll()
            .executeTakeFirst();
          if (row === undefined) {
            throw new Error(`model ${rec.id} was not stored`);
          }
          return toModel(row);
        },
        'llm model insert',
      );
    } catch (err) {
      throw mapModelError(err, 'model exists in provider');
    }
  }

  async update(orgId: string, id: string, patch: LlmModelPatch): Promise<LlmModel> {
    const { metadata, ...rest } = patch;
    const update: { name?: string; kind?: string; metadata?: string } = { ...rest };
    if (metadata !== undefined) {
      update.metadata = JSON.stringify(metadata);
    }
    try {
      return await orgTransactions().runInTransaction(
        orgId,
        async () => {
          await this.provider.openOrg(orgId);
          const row = await writeExecutorFor(orgId)
            .updateTable('llm_models')
            .set(update)
            .where('org_id', '=', orgId)
            .where('id', '=', id)
            .returningAll()
            .executeTakeFirst();
          if (row === undefined) {
            throw new ProviderModelNotFoundException(id);
          }
          return toModel(row);
        },
        'llm model update',
      );
    } catch (err) {
      throw mapModelError(err, 'model exists in provider');
    }
  }

  async delete(orgId: string, id: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .deleteFrom('llm_models')
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .execute();
      },
      'llm model delete',
    );
  }
}

function toModel(row: ModelRow): LlmModel {
  return {
    id: row.id,
    providerId: row.provider_id,
    name: row.name,
    kind: row.kind,
    metadata: JSON.parse(row.metadata) as unknown,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapModelError(err: unknown, conflict: string): never {
  if (err instanceof ProviderModelNotFoundException) {
    throw err;
  }
  if (isUniqueViolation(err) || isDatabaseBusy(err)) {
    throw new ProviderConflictException(conflict);
  }
  throw err;
}
