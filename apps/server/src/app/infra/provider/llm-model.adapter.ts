import { Injectable } from '@harnesys/brix';
import type { Kysely, Selectable, Transaction } from 'kysely';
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
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { isDatabaseBusy, isUniqueViolation } from '../persistence/db-constraint.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { LlmModelsTable, OrgDB } from '../persistence/schema/org-db.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';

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

  private writeExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return transactionExecutorOf(orgId) ?? session.kysely;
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
    const session = await this.provider.openOrg(orgId);
    try {
      const row = await this.writeExecutor(orgId, session)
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
    } catch (err) {
      throw mapModelError(err, 'model exists in provider');
    }
  }

  async update(orgId: string, id: string, patch: LlmModelPatch): Promise<LlmModel> {
    const session = await this.provider.openOrg(orgId);
    const { metadata, ...rest } = patch;
    const update: { name?: string; kind?: string; metadata?: string } = { ...rest };
    if (metadata !== undefined) {
      update.metadata = JSON.stringify(metadata);
    }
    try {
      const row = await this.writeExecutor(orgId, session)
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
    } catch (err) {
      throw mapModelError(err, 'model exists in provider');
    }
  }

  async delete(orgId: string, id: string): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    await this.writeExecutor(orgId, session)
      .deleteFrom('llm_models')
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .execute();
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
