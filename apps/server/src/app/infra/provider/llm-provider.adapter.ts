import { Injectable } from '@harnesys/brix';
import type { ModelRateLimits } from 'harnesys';
import type { Kysely, Selectable, Transaction } from 'kysely';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import {
  type LlmProvider,
  type LlmProviderInsert,
  type LlmProviderPatch,
  LlmProviderPort,
} from '../../domain/provider/llm-provider.port.ts';
import {
  ProviderConflictException,
  ProviderNotFoundException,
} from '../../domain/provider/provider.error.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { isDatabaseBusy, isUniqueViolation } from '../persistence/db-constraint.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { LlmProvidersTable, OrgDB } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

@Injectable()
export class LlmProviderAdapter extends LlmProviderPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  private readExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }

  async list(orgId: string): Promise<LlmProvider[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readExecutor(orgId, session)
      .selectFrom('llm_providers')
      .selectAll()
      .where('org_id', '=', orgId)
      .execute();
    return rows.map(toProvider);
  }

  async findById(orgId: string, id: string): Promise<LlmProvider | undefined> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.readExecutor(orgId, session)
      .selectFrom('llm_providers')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .executeTakeFirst();
    return row === undefined ? undefined : toProvider(row);
  }

  async findByName(orgId: string, name: string): Promise<LlmProvider | undefined> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.readExecutor(orgId, session)
      .selectFrom('llm_providers')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('name', '=', name)
      .executeTakeFirst();
    return row === undefined ? undefined : toProvider(row);
  }

  async insert(rec: LlmProviderInsert): Promise<LlmProvider> {
    try {
      return await orgTransactions().runInTransaction(
        rec.orgId,
        async () => {
          await this.provider.openOrg(rec.orgId);
          const row = await writeExecutorFor(rec.orgId)
            .insertInto('llm_providers')
            .values({
              org_id: rec.orgId,
              id: rec.id,
              name: rec.name,
              driver: rec.driver,
              api_url: rec.apiUrl,
              api_key: rec.apiKey,
              headers: JSON.stringify(rec.headers),
              enabled: rec.enabled,
              max_concurrent: rec.maxConcurrent,
              rate_limits: JSON.stringify(rec.rateLimits ?? {}),
              created_at: rec.createdAt,
              updated_at: rec.updatedAt,
            })
            .returningAll()
            .executeTakeFirst();
          if (row === undefined) {
            throw new Error(`provider ${rec.id} was not stored`);
          }
          return toProvider(row);
        },
        'llm provider insert',
      );
    } catch (err) {
      throw mapProviderError(err, 'provider exists');
    }
  }

  async update(orgId: string, id: string, patch: LlmProviderPatch): Promise<LlmProvider> {
    const update: {
      name?: string;
      driver?: string;
      api_url?: string | null;
      api_key?: string | null;
      headers?: string;
      enabled?: boolean;
      max_concurrent?: number | null;
      rate_limits?: string;
    } = {};
    if (patch.name !== undefined) {
      update.name = patch.name;
    }
    if (patch.driver !== undefined) {
      update.driver = patch.driver;
    }
    if (patch.apiUrl !== undefined) {
      update.api_url = patch.apiUrl;
    }
    if (patch.apiKey !== undefined) {
      update.api_key = patch.apiKey;
    }
    if (patch.headers !== undefined) {
      update.headers = JSON.stringify(patch.headers);
    }
    if (patch.enabled !== undefined) {
      update.enabled = patch.enabled;
    }
    if (patch.maxConcurrent !== undefined) {
      update.max_concurrent = patch.maxConcurrent;
    }
    if (patch.rateLimits !== undefined) {
      update.rate_limits = JSON.stringify(patch.rateLimits ?? {});
    }
    try {
      return await orgTransactions().runInTransaction(
        orgId,
        async () => {
          await this.provider.openOrg(orgId);
          const row = await writeExecutorFor(orgId)
            .updateTable('llm_providers')
            .set(update)
            .where('org_id', '=', orgId)
            .where('id', '=', id)
            .returningAll()
            .executeTakeFirst();
          if (row === undefined) {
            throw new ProviderNotFoundException(id);
          }
          return toProvider(row);
        },
        'llm provider update',
      );
    } catch (err) {
      throw mapProviderError(err, 'provider exists');
    }
  }

  async delete(orgId: string, id: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .deleteFrom('llm_providers')
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .execute();
      },
      'llm provider delete',
    );
  }
}

function toProvider(row: Selectable<LlmProvidersTable>): LlmProvider {
  return {
    id: row.id,
    orgId: row.org_id,
    name: row.name,
    driver: row.driver,
    apiUrl: row.api_url,
    apiKey: row.api_key,
    headers: JSON.parse(row.headers) as Record<string, string>,
    enabled: Boolean(row.enabled),
    maxConcurrent: row.max_concurrent,
    rateLimits: parseRateLimits(row.rate_limits),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function parseRateLimits(raw: string): ModelRateLimits | null {
  const parsed = JSON.parse(raw) as ModelRateLimits;
  return Object.keys(parsed).length > 0 ? parsed : null;
}

function mapProviderError(err: unknown, conflict: string): never {
  if (err instanceof ProviderNotFoundException) {
    throw err;
  }
  if (isUniqueViolation(err) || isDatabaseBusy(err)) {
    throw new ProviderConflictException(conflict);
  }
  throw err;
}
