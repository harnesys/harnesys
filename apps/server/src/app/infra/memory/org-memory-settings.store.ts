import type { Kysely, Selectable, Transaction } from 'kysely';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB, OrgMemorySettingsTable } from '../persistence/schema/org-db.ts';

export interface MemoryCrawlRecord {
  lastCrawlAt: string | null;
  lastCrawlSummary: string | null;
}

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
type SettingsRow = Selectable<OrgMemorySettingsTable>;

export class OrgMemorySettingsStore {
  constructor(private readonly provider: PersistenceProvider) {}

  async embedModelId(orgId: string): Promise<string | undefined> {
    return (await this.rowOf(orgId))?.embed_model_id ?? undefined;
  }

  async setEmbedModelId(orgId: string, modelId: string | null): Promise<void> {
    await this.patch(orgId, { embed_model_id: modelId });
  }

  async decisionModelId(orgId: string): Promise<string | undefined> {
    return (await this.rowOf(orgId))?.decision_model_id ?? undefined;
  }

  async setDecisionModelId(orgId: string, modelId: string | null): Promise<void> {
    await this.patch(orgId, { decision_model_id: modelId });
  }

  async triageRubric(orgId: string): Promise<string | undefined> {
    return (await this.rowOf(orgId))?.triage_rubric ?? undefined;
  }

  async setTriageRubric(orgId: string, rubric: string | null): Promise<void> {
    await this.patch(orgId, { triage_rubric: rubric });
  }

  async crawlInfo(orgId: string): Promise<MemoryCrawlRecord | undefined> {
    const row = await this.rowOf(orgId);
    return row === undefined
      ? undefined
      : { lastCrawlAt: row.last_crawl_at, lastCrawlSummary: row.last_crawl_summary };
  }

  async saveCrawlInfo(orgId: string, record: MemoryCrawlRecord): Promise<void> {
    await this.patch(orgId, {
      last_crawl_at: record.lastCrawlAt,
      last_crawl_summary: record.lastCrawlSummary,
    });
  }

  private async rowOf(orgId: string): Promise<SettingsRow | undefined> {
    const session = await this.provider.openOrg(orgId);
    return this.readerOf(orgId, session)
      .selectFrom('org_memory_settings')
      .selectAll()
      .where('org_id', '=', orgId)
      .executeTakeFirst();
  }

  private async patch(
    orgId: string,
    patch: Partial<
      Pick<
        OrgMemorySettingsTable,
        | 'embed_model_id'
        | 'decision_model_id'
        | 'triage_rubric'
        | 'last_crawl_at'
        | 'last_crawl_summary'
      >
    >,
  ): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const updatedAt = new Date().toISOString();
        await writeExecutorFor(orgId)
          .insertInto('org_memory_settings')
          .values({ org_id: orgId, updated_at: updatedAt, ...patch })
          .onConflict((conflict) =>
            conflict.column('org_id').doUpdateSet({ ...patch, updated_at: updatedAt }),
          )
          .execute();
      },
      'memory settings patch',
    );
  }

  private readerOf(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }
}
