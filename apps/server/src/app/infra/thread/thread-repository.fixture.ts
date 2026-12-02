import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import type { ThreadInsert } from '../../domain/thread/thread.ts';
import { sourceMaterializations } from '../org-sqlite/org.schema.ts';
import { ensureOrgSchema } from '../org-sqlite/org-sql-ensure.ts';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import { invalidateOrgSqliteCache, openOrgSqlite } from '../org-sqlite/org-sqlite-session.ts';
import type { ThreadRow } from '../org-sqlite/schema/index.ts';
import {
  agentsTable,
  attachmentsTable,
  compactionRequestsTable,
  issueBoardsTable,
  issuesTable,
  pendingPlacementsTable,
  runEventsTable,
  runsTable,
  threadAgentsTable,
  threadLogDeletionsTable,
  threadMessageQueueTable,
  threadParticipantsTable,
  threadPlansTable,
  threadsTable,
} from '../org-sqlite/schema/index.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { ThreadRepositoryAdapter } from './thread-repository.adapter.ts';

export const ORG_1 = 'org-1';
export const ORG_2 = 'org-2';
export const AGENT_A = '11111111-1111-4111-8111-111111111111';
export const AGENT_B = '22222222-2222-4222-8222-222222222222';
export const ISSUE_ID = '44444444-4444-4444-8444-444444444444';
export const SOURCE_ID = 'source-1';

const T0 = '2026-01-01T00:00:00.000Z';
const BOARD_ID = '33333333-3333-4333-8333-333333333333';

export interface RunSeed {
  runId: string;
  orgId?: string;
  threadId: string;
  status: string;
  createdAt: string;
  parentRunId?: string;
  leaseExpiresAt?: number;
  startedByUserId?: string;
  via?: string;
  onNodeId?: string;
}

export interface ThreadRepoHarness {
  adapter: ThreadRepositoryAdapter;
  provider: SqlitePersistenceProvider;
  layout: HostFsLayoutPort;
  rawThread(id: string): ThreadRow | undefined;
  countRows(table: string): number;
  baseThread(id: string, overrides?: Partial<ThreadInsert>): ThreadInsert;
  seedAgent(id: string, name: string): void;
  seedIssue(): void;
  seedSource(sourceId: string, localPath: string): void;
  seedThreadRow(id: string, orgId: string): void;
  seedMemberships(agentId: string, threadIds: string[]): void;
  seedRun(run: RunSeed): void;
  seedThreadWithRun(
    threadId: string,
    status: string,
    createdAt: string,
    extra?: Partial<RunSeed>,
  ): Promise<void>;
  seedCascadeRows(threadId: string): void;
  dispose(): void;
}

function createLayout(home: string): HostFsLayoutPort {
  return {
    orgDbPath: (orgId: string) => join(home, 'orgs', orgId, 'org.db'),
    ensureOrgDir: (orgId: string) => {
      mkdirSync(join(home, 'orgs', orgId), { recursive: true });
    },
  } as HostFsLayoutPort;
}

function baseThreadOf(id: string, overrides: Partial<ThreadInsert> = {}): ThreadInsert {
  return {
    id,
    orgId: ORG_1,
    title: id,
    kind: 'chat',
    parentThreadId: null,
    forkAt: null,
    inheritedEventCount: 0,
    metadata: {},
    runProfileId: null,
    runDirectory: null,
    createdAt: T0,
    updatedAt: T0,
    lastReadAt: T0,
    ...overrides,
  };
}

function ensureOrgDb(layout: HostFsLayoutPort, orgId: string): void {
  layout.ensureOrgDir(orgId);
  const sqlite = new Database(layout.orgDbPath(orgId), { create: true });
  try {
    sqlite.exec('PRAGMA foreign_keys = ON');
    ensureOrgSchema(
      (sql) => sqlite.exec(sql),
      (sql) => sqlite.query(sql).all() as { name: string }[],
    );
    const pragma = sqlite.query('PRAGMA foreign_keys').get() as { foreign_keys: number } | null;
    if (pragma?.foreign_keys !== 1) {
      throw new Error(`foreign_keys is off for ${orgId}`);
    }
  } finally {
    sqlite.close();
  }
}

function insertRun(database: OrgSqliteDb, run: RunSeed): void {
  database
    .insert(runsTable)
    .values({
      runId: run.runId,
      orgId: run.orgId ?? ORG_1,
      threadId: run.threadId,
      agentName: 'agent',
      status: run.status,
      parentRunId: run.parentRunId ?? null,
      leaseExpiresAt: run.leaseExpiresAt ?? null,
      startedByUserId: run.startedByUserId ?? null,
      via: run.via ?? 'direct',
      onNodeId: run.onNodeId ?? null,
      createdAt: run.createdAt,
      updatedAt: run.createdAt,
    })
    .run();
}

export function createThreadRepoHarness(home: string): ThreadRepoHarness {
  const layout = createLayout(home);
  ensureOrgDb(layout, ORG_1);
  ensureOrgDb(layout, ORG_2);
  const provider = new SqlitePersistenceProvider(layout);
  const adapter = new ThreadRepositoryAdapter(provider);
  const db = (orgId = ORG_1): OrgSqliteDb => openOrgSqlite(layout, orgId).db;

  return {
    adapter,
    provider,
    layout,
    rawThread: (id) => db().select().from(threadsTable).where(eq(threadsTable.id, id)).get(),
    countRows: (table) => {
      const row = openOrgSqlite(layout, ORG_1)
        .sqlite.query(`SELECT COUNT(*) AS n FROM ${table}`)
        .get() as { n: number } | null;
      return row?.n ?? -1;
    },
    baseThread: baseThreadOf,
    seedAgent: (id, name) => {
      db()
        .insert(agentsTable)
        .values({
          id,
          orgId: ORG_1,
          name,
          role: 'coder',
          instructions: '',
          model: 'test-model',
          createdAt: T0,
          updatedAt: T0,
        })
        .run();
    },
    seedIssue: () => {
      db()
        .insert(issueBoardsTable)
        .values({ id: BOARD_ID, orgId: ORG_1, name: 'board', createdAt: T0, updatedAt: T0 })
        .run();
      db()
        .insert(issuesTable)
        .values({
          id: ISSUE_ID,
          orgId: ORG_1,
          boardId: BOARD_ID,
          title: 'issue',
          statusKey: 'todo',
          createdAt: T0,
          updatedAt: T0,
        })
        .run();
    },
    seedSource: (sourceId, localPath) => {
      db()
        .insert(sourceMaterializations)
        .values({
          orgId: ORG_1,
          sourceId,
          hostId: 'host-1',
          origin: 'git',
          localPath,
          state: 'ready',
          updatedAt: T0,
        })
        .run();
    },
    seedThreadRow: (id, orgId) => {
      db()
        .insert(threadsTable)
        .values({
          id,
          orgId,
          title: id,
          kind: 'chat',
          policy: JSON.stringify({ version: 1 }),
          metadata: '{}',
          inheritedEventCount: '0',
          createdAt: T0,
          updatedAt: T0,
          lastReadAt: T0,
        })
        .run();
    },
    seedRun: (run) => insertRun(db(), run),
    seedMemberships: (agentId, threadIds) => {
      if (threadIds.length === 0) {
        return;
      }
      db()
        .insert(threadAgentsTable)
        .values(threadIds.map((threadId) => ({ orgId: ORG_1, threadId, agentId, createdAt: T0 })))
        .run();
    },
    seedThreadWithRun: async (threadId, status, createdAt, extra = {}) => {
      await adapter.insert(baseThreadOf(threadId));
      insertRun(db(), { runId: `run-${threadId}`, threadId, status, createdAt, ...extra });
    },
    seedCascadeRows: (threadId) => {
      const database = db();
      database
        .insert(runsTable)
        .values({
          runId: 'run-1',
          orgId: ORG_1,
          threadId,
          agentName: 'agent',
          status: 'running',
          createdAt: T0,
          updatedAt: T0,
        })
        .run();
      database
        .insert(runEventsTable)
        .values({
          orgId: ORG_1,
          threadId,
          threadSeq: 1,
          runId: 'run-1',
          type: 'message',
          timestamp: 1,
        })
        .run();
      database
        .insert(threadAgentsTable)
        .values({ orgId: ORG_1, threadId, agentId: AGENT_A, createdAt: T0 })
        .run();
      database
        .insert(attachmentsTable)
        .values({
          id: 'att-1',
          orgId: ORG_1,
          threadId,
          name: 'a.txt',
          mediaType: 'text/plain',
          createdAt: T0,
        })
        .run();
      database
        .insert(threadMessageQueueTable)
        .values({
          itemId: 'q-1',
          orgId: ORG_1,
          threadId,
          threadSeq: 1,
          targetAgentId: AGENT_A,
          queuedAt: T0,
        })
        .run();
      database
        .insert(threadLogDeletionsTable)
        .values({ orgId: ORG_1, threadId, fromThreadSeq: 1, toThreadSeq: 1, deletedAt: 1 })
        .run();
      database
        .insert(compactionRequestsTable)
        .values({
          requestId: 'c-1',
          threadId,
          targetRunId: 'run-1',
          status: 'queued',
          queuedAt: T0,
        })
        .run();
      database
        .insert(threadParticipantsTable)
        .values({
          id: 'p-1',
          orgId: ORG_1,
          threadId,
          provider: 'telegram',
          providerUserId: 'u-1',
          displayName: 'User',
          firstSeenAt: T0,
          createdAt: T0,
          updatedAt: T0,
        })
        .run();
      database.insert(threadPlansTable).values({ orgId: ORG_1, threadId, updatedAt: T0 }).run();
      database
        .insert(pendingPlacementsTable)
        .values({
          runId: 'run-1',
          threadId,
          profileId: 'profile-1',
          createdAt: T0,
          lastReason: 'waiting',
          triggerKind: 'message',
          triggerId: 't-1',
          payloadJson: '{}',
        })
        .run();
    },
    dispose: () => {
      invalidateOrgSqliteCache(layout, ORG_1);
      invalidateOrgSqliteCache(layout, ORG_2);
    },
  };
}
