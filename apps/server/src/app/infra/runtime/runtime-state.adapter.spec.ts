import { Database } from 'bun:sqlite';
import { afterAll, describe, expect, test } from 'bun:test';
import type { Snapshot } from 'harnesys';
import { CREATE_RUN_SNAPSHOTS_SQL } from '../org-sqlite/org-sql.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { RuntimeStateStore, repairDanglingToolCalls } from './runtime-state.adapter.ts';

const ORG_ID = 'org-1';

class MemoryOrgProvider extends PersistenceProvider {
  readonly dialect = 'sqlite' as const;

  constructor(private readonly session: OrgSession) {
    super();
  }

  override openOrg(): Promise<OrgSession> {
    return Promise.resolve(this.session);
  }
}

function snapOf(runId: string, status: string, sequence = 5): Snapshot {
  return {
    sessionId: 'thread-1',
    runId,
    definitionHash: 'h',
    planHash: 'p',
    sequence,
    status,
    runtimeVersion: '0.3.0',
    initialInput: null,
    state: { messages: [{ role: 'user', content: 'hi' }] },
    cursor: {
      nodes: { act: { phase: 'executing', nodeExecutionId: `${runId}:act:1` } },
      budget: { steps: 3, tokens: 10, startedAt: 1 },
    },
  };
}

describe('RuntimeStateStore', () => {
  const sqlite = new Database(':memory:');
  sqlite.exec('PRAGMA foreign_keys = OFF');
  sqlite.exec(CREATE_RUN_SNAPSHOTS_SQL);
  const kysely = createBunSqliteKysely<OrgDB>(sqlite);
  const session = { kysely, kyselyReader: kysely };
  const transactions = new OrgTransactionStore(
    new MemoryOrgProvider({
      orgId: ORG_ID,
      dialect: 'sqlite',
      kysely,
      kyselyReader: kysely,
    }),
    new RecordingLogger(),
  );
  afterAll(() => sqlite.close());

  function store(threadId: string, runId: string | null): RuntimeStateStore {
    return new RuntimeStateStore(ORG_ID, threadId, runId, session, transactions);
  }

  function insertSnapshot(values: {
    runId: string;
    sessionId: string;
    snapshot: Snapshot;
    status: string;
    runtimeVersion: string;
  }): void {
    sqlite
      .prepare(
        `INSERT INTO run_snapshots (org_id, run_id, session_id, snapshot, status, runtime_version, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        ORG_ID,
        values.runId,
        values.sessionId,
        JSON.stringify(values.snapshot),
        values.status,
        values.runtimeVersion,
        Date.now(),
      );
  }

  test('roundtrip: commit then load from a fresh instance with the same run binding', async () => {
    const writer = store('thread-1', 'run-1');
    const snapshot = snapOf('run-1', 'running');
    await writer.commit(snapshot, [], { kind: 'recorded', sequence: snapshot.sequence });
    const loaded = await store('thread-1', 'run-1').load();
    expect(loaded?.runId).toBe('run-1');
    expect(loaded?.status).toBe('running');
    expect(loaded?.sequence).toBe(5);
    expect(loaded?.cursor.nodes.act?.phase).toBe('executing');
    expect(loaded?.state.messages).toEqual([{ role: 'user', content: 'hi' }]);
  });

  test('load returns null for a different run binding', async () => {
    expect(await store('thread-1', 'run-other').load()).toBeNull();
  });

  test('load ignores a stored seed snapshot and falls back to replay', async () => {
    insertSnapshot({
      runId: 'run-seed',
      sessionId: 'thread-1',
      snapshot: { ...snapOf('run-seed', 'idle'), runtimeVersion: 'seed' },
      status: 'idle',
      runtimeVersion: 'seed',
    });
    expect(await store('thread-1', 'run-seed').load()).toBeNull();
  });

  test('terminal commit deletes the stored snapshot row', async () => {
    const writer = store('thread-1', 'run-1');
    const done = { ...snapOf('run-1', 'completed'), sequence: 6 };
    await writer.commit(done, [], { kind: 'recorded', sequence: 6 });
    const row = sqlite
      .query("SELECT COUNT(*) AS c FROM run_snapshots WHERE run_id = 'run-1'")
      .get() as { c: number };
    expect(row.c).toBe(0);
    expect(await store('thread-1', 'run-1').load()).toBeNull();
  });

  test('load throws on incompatible runtimeVersion', async () => {
    const oldSnapshot = snapOf('run-old', 'running');
    oldSnapshot.runtimeVersion = '0.0.1';
    insertSnapshot({
      runId: 'run-old',
      sessionId: 'thread-1',
      snapshot: oldSnapshot,
      status: 'running',
      runtimeVersion: '0.0.1',
    });
    expect(store('thread-1', 'run-old').load()).rejects.toThrow('not supported');
  });

  test('thread-bound state stays memory-only', async () => {
    const thread = store('thread-2', null);
    const snapshot = snapOf('run-9', 'running');
    await thread.commit(snapshot, [], { kind: 'recorded', sequence: 1 });
    const rows = sqlite
      .query("SELECT COUNT(*) AS c FROM run_snapshots WHERE session_id = 'thread-2'")
      .get() as { c: number };
    expect(rows.c).toBe(0);
    expect((await thread.load())?.runId).toBe('run-9');
  });

  test('child state persists a parked snapshot across parent instances', async () => {
    const parent = store('thread-1', 'run-child-parent');
    const parked = snapOf('spawn-1', 'needs_input', 8);
    parked.cursor.interrupt = {
      interruptId: 'perm/spawn-1:act:3/0',
      reason: 'allow process?',
      resumeSchema: { type: 'object' },
      nodeId: 'act',
      source: 'permission',
      output: { toolCalls: [{ id: 'call_1', name: 'shell', args: { command: 'echo hi' } }] },
    };
    await parent.child('spawn-1').commit(parked, [], { kind: 'recorded', sequence: 8 });
    const loaded = await store('thread-1', 'run-child-parent').child('spawn-1').load();
    expect(loaded?.runId).toBe('spawn-1');
    expect(loaded?.status).toBe('needs_input');
    expect(loaded?.cursor.interrupt?.output).toEqual(parked.cursor.interrupt?.output);
  });

  test('load repairs a dangling tool call left by a crash', async () => {
    const snapshot = snapOf('run-1', 'running');
    snapshot.state = {
      messages: [
        { role: 'user', content: 'hi' },
        {
          role: 'assistant',
          content: '',
          toolCalls: [
            { name: 'mcp_list', args: {}, id: 'call_x' },
            { name: 'mcp_check', args: {}, id: 'call_y' },
          ],
          finishReason: 'tool-calls',
        },
      ],
    };
    insertSnapshot({
      runId: 'run-1',
      sessionId: 'thread-1',
      snapshot,
      status: 'running',
      runtimeVersion: '0.3.0',
    });
    const loaded = await store('thread-1', 'run-1').load();
    const messages = loaded?.state.messages as Array<{
      role: string;
      toolCallId?: string;
      content?: unknown;
    }>;
    expect(messages).toHaveLength(4);
    expect(messages[2]).toMatchObject({ role: 'tool', toolCallId: 'call_x', name: 'mcp_list' });
    expect(messages[3]).toMatchObject({ role: 'tool', toolCallId: 'call_y', name: 'mcp_check' });
    expect(String(messages[2]?.content)).toContain('interrupted');
  });

  test('load skips repair for a snapshot parked on an interrupt', async () => {
    const snapshot = snapOf('run-hitl', 'needs_input');
    snapshot.cursor.interrupt = {
      interruptId: 'perm/x/0',
      reason: 'allow process?',
      resumeSchema: { type: 'object' },
      nodeId: 'act',
      source: 'permission',
      tool: { name: 'shell', input: {}, toolCallId: 'call_x' },
    };
    snapshot.state = {
      messages: [
        { role: 'user', content: 'hi' },
        {
          role: 'assistant',
          content: '',
          toolCalls: [{ name: 'shell', args: {}, id: 'call_x' }],
          finishReason: 'tool-calls',
        },
      ],
    };
    insertSnapshot({
      runId: 'run-hitl',
      sessionId: 'thread-1',
      snapshot,
      status: 'needs_input',
      runtimeVersion: '0.3.0',
    });
    expect((await store('thread-1', 'run-hitl').load())?.state.messages).toHaveLength(2);
  });

  test('repair keeps answered calls and inserts only the missing ones', () => {
    const snapshot = snapOf('run-1', 'running');
    snapshot.state = {
      messages: [
        {
          role: 'assistant',
          toolCalls: [
            { name: 'a', args: {}, id: 'call_1' },
            { name: 'b', args: {}, id: 'call_2' },
          ],
        },
        { role: 'tool', toolCallId: 'call_1', name: 'a', content: 'ok' },
      ],
    };
    expect(repairDanglingToolCalls(snapshot)).toBe(1);
    const messages = snapshot.state.messages as Array<{ role: string; toolCallId?: string }>;
    expect(messages).toHaveLength(3);
    expect(messages[1]).toMatchObject({ role: 'tool', toolCallId: 'call_2' });
    expect(messages[2]).toMatchObject({ role: 'tool', toolCallId: 'call_1' });
  });
});
