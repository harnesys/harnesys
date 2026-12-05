import { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { openOrgSqlite, teardownOrgSqlite } from '../org-sqlite/org-sqlite-session.ts';
import {
  actorsTable,
  agentsTable,
  attachmentsTable,
  runEventsTable,
  runSnapshotsTable,
  runsTable,
  threadMembersTable,
  threadParticipantsTable,
  threadPlansTable,
  threadsTable,
} from '../org-sqlite/schema/index.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { AttachmentRepositoryAdapter } from './attachment-repository.adapter.ts';
import { ThreadExportReaderAdapter } from './thread-export-reader.adapter.ts';
import { ThreadMemberRepositoryAdapter } from './thread-member-repository.adapter.ts';
import { ThreadParticipantRepositoryAdapter } from './thread-participant-repository.adapter.ts';
import { ThreadRepositoryAdapter } from './thread-repository.adapter.ts';

const ORG_A = 'org-a';
const ORG_B = 'org-b';
const AGENT_A = 'agent-a';
const AGENT_B = 'agent-b';
const ACTOR_A = 'actor-a';
const ACTOR_B = 'actor-b';
const THREAD_A = 'thread-a';
const THREAD_B = 'thread-b';
const RUN_A = 'run-a';
const RUN_B = 'run-b';
const AT = '2026-01-01T00:00:00.000Z';

function sharedLayoutAt(home: string): HostFsLayoutPort {
  return {
    orgDbPath: (_orgId: string) => join(home, 'shared', 'org.db'),
    identityDbPath: () => join(home, 'identity.db'),
    ensureOrgDir: (_orgId: string) => {
      mkdirSync(join(home, 'shared'), { recursive: true });
    },
  } as HostFsLayoutPort;
}
function seedPeripherals(layout: HostFsLayoutPort): void {
  const database = openOrgSqlite(layout, ORG_A).db;
  database
    .insert(agentsTable)
    .values([
      {
        id: AGENT_A,
        orgId: ORG_A,
        name: 'alpha',
        role: 'coder',
        instructions: '',
        createdAt: AT,
        updatedAt: AT,
      },
      {
        id: AGENT_B,
        orgId: ORG_B,
        name: 'beta',
        role: 'coder',
        instructions: '',
        createdAt: AT,
        updatedAt: AT,
      },
    ])
    .run();

  database
    .insert(actorsTable)
    .values([
      {
        id: ACTOR_A,
        orgId: ORG_A,
        kind: 'agent',
        refId: AGENT_A,
        displayName: 'alpha',
        status: 'active',
        listed: false,
        createdAt: AT,
        updatedAt: AT,
      },
      {
        id: ACTOR_B,
        orgId: ORG_B,
        kind: 'agent',
        refId: AGENT_B,
        displayName: 'beta',
        status: 'active',
        listed: false,
        createdAt: AT,
        updatedAt: AT,
      },
    ])
    .run();
  database
    .insert(threadsTable)
    .values([
      {
        id: THREAD_A,
        orgId: ORG_A,
        title: THREAD_A,
        visibility: 'org',
        dmKey: null,
        createdAt: AT,
        updatedAt: AT,
      },
      {
        id: THREAD_B,
        orgId: ORG_B,
        title: THREAD_B,
        visibility: 'org',
        dmKey: null,
        createdAt: AT,
        updatedAt: AT,
      },
    ])
    .run();
  database
    .insert(threadMembersTable)
    .values([
      { orgId: ORG_A, threadId: THREAD_A, actorId: ACTOR_A, role: 'member', joinedAt: AT },
      { orgId: ORG_B, threadId: THREAD_B, actorId: ACTOR_B, role: 'member', joinedAt: AT },
    ])
    .run();
  database
    .insert(threadParticipantsTable)
    .values([
      {
        id: 'participant-a',
        orgId: ORG_A,
        threadId: THREAD_A,
        provider: 'app',
        providerUserId: 'user-a',
        displayName: 'User A',
        firstSeenAt: AT,
        createdAt: AT,
        updatedAt: AT,
      },
      {
        id: 'participant-b',
        orgId: ORG_B,
        threadId: THREAD_B,
        provider: 'app',
        providerUserId: 'user-b',
        displayName: 'User B',
        firstSeenAt: AT,
        createdAt: AT,
        updatedAt: AT,
      },
    ])
    .run();
  database
    .insert(attachmentsTable)
    .values([
      {
        id: 'attachment-a',
        orgId: ORG_A,
        threadId: THREAD_A,
        name: 'a.txt',
        mediaType: 'text/plain',
        createdAt: AT,
      },
      {
        id: 'attachment-b',
        orgId: ORG_B,
        threadId: THREAD_B,
        name: 'b.txt',
        mediaType: 'text/plain',
        createdAt: AT,
      },
    ])
    .run();
  database
    .insert(runsTable)
    .values([
      {
        runId: RUN_A,
        orgId: ORG_A,
        threadId: THREAD_A,
        agentName: 'alpha',
        status: 'completed',
        createdAt: AT,
        updatedAt: AT,
      },
      {
        runId: RUN_B,
        orgId: ORG_B,
        threadId: THREAD_B,
        agentName: 'beta',
        status: 'completed',
        createdAt: AT,
        updatedAt: AT,
      },
    ])
    .run();
  database
    .insert(runEventsTable)
    .values([
      {
        orgId: ORG_A,
        threadId: THREAD_A,
        threadSeq: 1,
        runId: RUN_A,
        seq: 1,
        type: 'user',
        timestamp: 1,
      },
      {
        orgId: ORG_B,
        threadId: THREAD_B,
        threadSeq: 1,
        runId: RUN_B,
        seq: 1,
        type: 'user',
        timestamp: 2,
      },
    ])
    .run();
  database
    .insert(runSnapshotsTable)
    .values([
      {
        runId: RUN_A,
        sessionId: 'session-a',
        snapshot: '{"a":1}',
        status: 'completed',
        runtimeVersion: '1',
        updatedAt: 1,
      },
      {
        runId: RUN_B,
        sessionId: 'session-b',
        snapshot: '{"b":1}',
        status: 'completed',
        runtimeVersion: '1',
        updatedAt: 2,
      },
    ])
    .run();
  database
    .insert(threadPlansTable)
    .values([
      { orgId: ORG_A, threadId: THREAD_A, snapshotJson: '{"plan":"a"}', updatedAt: AT },
      { orgId: ORG_B, threadId: THREAD_B, snapshotJson: '{"plan":"b"}', updatedAt: AT },
    ])
    .run();
}

function countOf(sqlite: Database, table: string, orgId: string, threadId: string): number {
  const row = sqlite
    .query(`SELECT COUNT(*) AS n FROM ${table} WHERE org_id = ? AND thread_id = ?`)
    .get(orgId, threadId) as { n: number } | null;
  return row?.n ?? -1;
}

describe('thread peripherals org scope', () => {
  let home: string;
  let layout: HostFsLayoutPort;
  let provider: SqlitePersistenceProvider;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-thread-peripherals-'));
    layout = sharedLayoutAt(home);
    seedPeripherals(layout);
    provider = new SqlitePersistenceProvider(layout);
    bindOrgTransactions(new OrgTransactionStore(provider, new RecordingLogger()));
  });

  afterEach(async () => {
    unbindOrgTransactions();
    await teardownOrgSqlite(layout, ORG_A);
    rmSync(home, { recursive: true, force: true });
  });

  test('every repository read and write stays inside its org', async () => {
    const members = new ThreadMemberRepositoryAdapter(provider);
    const actorIds = (await members.listByThread(ORG_A, THREAD_A)).map((row) => row.actorId);
    expect(actorIds).toEqual([ACTOR_A]);
    expect(await members.listByThread(ORG_A, THREAD_B)).toEqual([]);
    expect(
      (await members.listByThreads(ORG_A, [THREAD_A, THREAD_B])).map((row) => row.threadId),
    ).toEqual([THREAD_A]);
    expect(await members.listThreadIdsByActor(ORG_A, ACTOR_B)).toEqual([]);
    expect(await members.listThreadIdsByActor(ORG_A, ACTOR_A)).toEqual([THREAD_A]);

    const participants = new ThreadParticipantRepositoryAdapter(provider);
    expect((await participants.listByThread(ORG_A, THREAD_A)).map((row) => row.id)).toEqual([
      'participant-a',
    ]);
    expect(
      (await participants.listByThreads(ORG_A, [THREAD_A, THREAD_B])).map((row) => row.threadId),
    ).toEqual([THREAD_A]);
    expect(await participants.findById(ORG_A, THREAD_B, 'participant-b')).toBeUndefined();

    const attachments = new AttachmentRepositoryAdapter(provider);
    expect((await attachments.listByThread(ORG_A, THREAD_A)).map((row) => row.id)).toEqual([
      'attachment-a',
    ]);
    expect(await attachments.findById(ORG_A, 'attachment-b')).toBeUndefined();

    await members.remove(ORG_A, THREAD_B, AGENT_B);
    await participants.remove(ORG_A, THREAD_B, 'participant-b');
    await attachments.removeByThread(ORG_A, THREAD_B);

    expect(await members.listByThread(ORG_B, THREAD_B)).toHaveLength(1);
    expect(await participants.listByThread(ORG_B, THREAD_B)).toHaveLength(1);
    expect(await attachments.listByThread(ORG_B, THREAD_B)).toHaveLength(1);
  });

  test('the export reader filters events, runs, snapshots, and plans by org', async () => {
    const reader = new ThreadExportReaderAdapter(provider);

    expect((await reader.readEvents(ORG_A, THREAD_A)).map((row) => row.threadSeq)).toEqual([1]);
    expect(await reader.readEvents(ORG_A, THREAD_B)).toEqual([]);
    expect((await reader.readRuns(ORG_A, THREAD_A)).map((row) => row.runId)).toEqual([RUN_A]);
    expect(await reader.readRuns(ORG_A, THREAD_B)).toEqual([]);
    const sessionIds = (await reader.readSnapshots(ORG_A, THREAD_A)).map((row) => row.sessionId);
    expect(sessionIds).toEqual(['session-a']);
    expect(await reader.readSnapshots(ORG_A, THREAD_B)).toEqual([]);
    expect(await reader.readPlan(ORG_A, THREAD_A)).toMatchObject({ snapshot: '{"plan":"a"}' });
    expect(await reader.readPlan(ORG_A, THREAD_B)).toBeNull();
    expect((await reader.readEvents(ORG_B, THREAD_B)).map((row) => row.timestamp)).toEqual([2]);
  });

  test('deleting a thread removes its members and attachments but leaves its plan', async () => {
    const threads = new ThreadRepositoryAdapter(provider);
    const sqlite = openOrgSqlite(layout, ORG_A).sqlite;

    await threads.delete(ORG_A, THREAD_A);

    expect(countOf(sqlite, 'thread_members', ORG_A, THREAD_A)).toBe(0);
    expect(countOf(sqlite, 'attachments', ORG_A, THREAD_A)).toBe(0);
    expect(countOf(sqlite, 'thread_plans', ORG_A, THREAD_A)).toBe(1);
    expect(countOf(sqlite, 'thread_members', ORG_B, THREAD_B)).toBe(1);
    expect(countOf(sqlite, 'attachments', ORG_B, THREAD_B)).toBe(1);
    expect(countOf(sqlite, 'thread_plans', ORG_B, THREAD_B)).toBe(1);
  });
});
