import type { SessionEvent } from 'harnesys';
import type { AppConfig } from '../../../../config.schema.ts';
import { AppConfigSchema } from '../../../../config.schema.ts';
import type { ThreadRecord } from '../../../domain/thread/thread.ts';
import { EventClaimAdapter } from '../../org-sqlite/event-claim.adapter.ts';
import { PendingCheckpointStore } from '../../runtime/pending-checkpoint.store.ts';
import { runStoreSessionOf } from '../../runtime/run-append-context.ts';
import { SqliteRunEventStore } from '../../runtime/sqlite-run-events.adapter.ts';
import { SqliteRunLifecycleStore } from '../../runtime/sqlite-run-lifecycle.adapter.ts';
import { ThreadHistoryPageAdapter } from '../../thread/thread-history-page.adapter.ts';
import { ThreadRepositoryAdapter } from '../../thread/thread-repository.adapter.ts';
import type { OrgSession } from '../persistence-provider.ts';
import { RecordingLogger } from '../sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../transaction/org-transaction.store.ts';
import { PostgresPersistenceProvider } from './postgres-persistence-provider.ts';

export const DATABASE_URL = process.env.DATABASE_URL?.trim() ?? '';
export const RUN_POSTGRES = /^postgres(ql)?:\/\//.test(DATABASE_URL);

export function postgresConfig(databaseUrl: string): AppConfig {
  return AppConfigSchema.parse({
    server: {},
    app: { name: 'Harnesys', version: 'test' },
    storage: { mode: '', databaseUrl },
  });
}

export function uniqueId(label: string): string {
  return `${label}-${crypto.randomUUID()}`;
}

export function fieldOf(event: SessionEvent, key: string): unknown {
  return Reflect.get(event, key);
}

export interface RunStores {
  session: OrgSession;
  events: SqliteRunEventStore;
  lifecycle: SqliteRunLifecycleStore;
}

export class PostgresRuntimeNode {
  readonly provider: PostgresPersistenceProvider;
  readonly transactions: OrgTransactionStore;
  readonly claims: EventClaimAdapter;
  readonly threads: ThreadRepositoryAdapter;
  readonly history: ThreadHistoryPageAdapter;
  private readonly storesByOrg = new Map<string, Promise<RunStores>>();

  constructor(databaseUrl: string = DATABASE_URL) {
    this.provider = new PostgresPersistenceProvider(postgresConfig(databaseUrl));
    this.transactions = new OrgTransactionStore(this.provider, new RecordingLogger());
    this.claims = new EventClaimAdapter(this.provider);
    this.threads = new ThreadRepositoryAdapter(this.provider);
    this.history = new ThreadHistoryPageAdapter(this.provider);
  }

  stores(orgId: string): Promise<RunStores> {
    const cached = this.storesByOrg.get(orgId);
    if (cached !== undefined) {
      return cached;
    }
    const opened = this.openStores(orgId);
    this.storesByOrg.set(orgId, opened);
    return opened;
  }

  private async openStores(orgId: string): Promise<RunStores> {
    const session = await this.provider.openOrg(orgId);
    await session.kysely
      .insertInto('agents')
      .values({
        org_id: orgId,
        id: 'agent-1',
        name: 'agent-1',
        role: 'coder',
        instructions: '',
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      })
      .onConflict((conflict) => conflict.columns(['org_id', 'id']).doNothing())
      .execute();
    const checkpoints = new PendingCheckpointStore(orgId);
    const events = new SqliteRunEventStore({
      session: runStoreSessionOf(session),
      orgId,
      transactions: this.transactions,
      checkpoints,
    });
    const lifecycle = new SqliteRunLifecycleStore({
      session,
      orgId,
      transactions: this.transactions,
      checkpoints,
      appendWithinTx: (executor, runId, threadId, pending) =>
        events.appendWithinTx(executor, runId, threadId, pending),
    });
    return { session, events, lifecycle };
  }

  async close(): Promise<void> {
    const stores = await Promise.all(this.storesByOrg.values());
    for (const store of stores) {
      await store.events.close();
    }
    await this.provider.onModuleDestroy();
  }
}

export async function insertThread(
  threads: ThreadRepositoryAdapter,
  orgId: string,
  id: string,
): Promise<ThreadRecord> {
  return threads.insert({
    id,
    orgId,
    title: id,
    kind: 'chat',
    parentThreadId: null,
    forkAt: null,
    inheritedEventCount: 0,
    metadata: {},
    runProfileId: null,
    runDirectory: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
}

export async function cleanupOrgs(session: OrgSession, orgIds: readonly string[]): Promise<void> {
  if (orgIds.length === 0) {
    return;
  }
  const db = session.kysely;
  await db.deleteFrom('event_claims').where('org_id', 'in', orgIds).execute();
  await db.deleteFrom('thread_message_queue').where('org_id', 'in', orgIds).execute();
  await db.deleteFrom('thread_log_deletions').where('org_id', 'in', orgIds).execute();
  await db.deleteFrom('run_events').where('org_id', 'in', orgIds).execute();
  await db.deleteFrom('runs').where('org_id', 'in', orgIds).execute();
  await db.deleteFrom('thread_members').where('org_id', 'in', orgIds).execute();
  await db.deleteFrom('thread_read_states').where('org_id', 'in', orgIds).execute();
  await db.deleteFrom('attachments').where('org_id', 'in', orgIds).execute();
  await db.deleteFrom('thread_plans').where('org_id', 'in', orgIds).execute();
  await db.deleteFrom('thread_participants').where('org_id', 'in', orgIds).execute();
  await db.deleteFrom('source_materializations').where('org_id', 'in', orgIds).execute();
  await db.deleteFrom('threads').where('org_id', 'in', orgIds).execute();
}
