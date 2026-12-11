import type { AppConfig } from '../../../../config.schema.ts';
import { AppConfigSchema } from '../../../../config.schema.ts';
import type { OrgSession } from '../persistence-provider.ts';
import { RecordingLogger } from '../sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../transaction/org-transaction.store.ts';
import { PostgresPersistenceProvider } from './postgres-persistence-provider.ts';

export function auxConfig(databaseUrl: string): AppConfig {
  return AppConfigSchema.parse({
    server: {},
    app: { name: 'Harnesys', version: 'test' },
    storage: { mode: '', databaseUrl },
  });
}

export function auxOrgId(label: string): string {
  return `p42d-aux-${label}-${crypto.randomUUID()}`;
}

export class PostgresAuxHarness {
  readonly orgs: string[] = [];
  readonly provider: PostgresPersistenceProvider;
  session!: OrgSession;
  readonly transactions: OrgTransactionStore;

  constructor(databaseUrl: string) {
    this.provider = new PostgresPersistenceProvider(auxConfig(databaseUrl));
    this.transactions = new OrgTransactionStore(this.provider, new RecordingLogger());
  }

  async init(): Promise<void> {
    this.session = await this.provider.openOrg(auxOrgId('migrations'));
  }

  async orgId(label: string): Promise<string> {
    const id = auxOrgId(label);
    this.orgs.push(id);
    const now = new Date().toISOString();
    await this.session.kysely
      .insertInto('orgs')
      .values({ id, name: id, created_at: now, updated_at: now })
      .onConflict((conflict) => conflict.column('id').doNothing())
      .execute();
    return id;
  }

  async insertThread(orgId: string, threadId: string, title = 'aux'): Promise<void> {
    const now = new Date().toISOString();
    await this.session.kysely
      .insertInto('threads')
      .values({
        id: threadId,
        org_id: orgId,
        title,
        created_at: now,
        updated_at: now,
      })
      .execute();
  }

  async close(): Promise<void> {
    if (this.orgs.length > 0) {
      for (const table of [
        'compaction_requests',
        'run_snapshots',
        'runs',
        'threads',
        'org_audit',
        'signals',
        'model_quota_reservations',
        'model_quota_windows',
        'org_config_revisions',
        'source_operation_grants',
        'source_write_leases',
        'source_path_locks',
        'source_backup_selection',
      ] as const) {
        await this.session.kysely.deleteFrom(table).where('org_id', 'in', this.orgs).execute();
      }
      await this.session.kysely.deleteFrom('orgs').where('id', 'in', this.orgs).execute();
    }
    await this.provider.onModuleDestroy();
  }
}
