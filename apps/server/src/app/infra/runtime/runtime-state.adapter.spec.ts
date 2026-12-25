import { Database } from 'bun:sqlite';
import { afterAll, describe, expect, test } from 'bun:test';
import type { Event, Snapshot } from 'harnesys';
import { CREATE_RUN_SNAPSHOTS_SQL } from '../org-sqlite/org-sql.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { PendingCheckpointSink } from './pending-checkpoint.sink.ts';
import { PendingCheckpointStore } from './pending-checkpoint.store.ts';
import { requireRunTransactionExecutor } from './run-append-context.ts';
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

function eventOf(runId: string, type: string, engSeq: number): Event {
  return {
    eventId: `${runId}-${type}-${engSeq}`,
    type,
    timestamp: 1,
    sessionId: 'thread-1',
    runId,
    agentId: 'agent-1',
    sequence: engSeq,
    metadata: { engSeq },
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

  function harnessOf() {
    const checkpoints = new PendingCheckpointStore(ORG_ID);
    const sink = new PendingCheckpointSink(checkpoints);
    return {
      checkpoints,
      store: (threadId: string, runId: string | null) =>
        new RuntimeStateStore(ORG_ID, threadId, runId, session, sink),
    };
  }

  async function flush(
    checkpoints: PendingCheckpointStore,
    runIds: readonly string[],
  ): Promise<void> {
    await transactions.runInTransaction(ORG_ID, async () => {
      await checkpoints.flush(requireRunTransactionExecutor(ORG_ID), runIds);
    });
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

  function snapshotCount(runId: string): number {
    const row = sqlite
      .prepare('SELECT COUNT(*) AS count FROM run_snapshots WHERE run_id = ?')
      .get(runId) as { count: number };
    return row.count;
  }

  test('a boundary commit becomes durable only after the pending checkpoint flushes', async () => {
    const { checkpoints, store } = harnessOf();
    const writer = store('thread-1', 'run-1');
    const snapshot = snapOf('run-1', 'running', 6);
    await writer.commit(snapshot, [eventOf('run-1', 'model.completed', 6)], {
      kind: 'recorded',
      sequence: 6,
    });

    expect(snapshotCount('run-1')).toBe(0);
    expect(checkpoints.pendingOf('run-1')?.engSeq).toBe(6);

    await flush(checkpoints, ['run-1']);
    const loaded = await store('thread-1', 'run-1').load();
    expect(loaded?.runId).toBe('run-1');
    expect(loaded?.status).toBe('running');
    expect(loaded?.sequence).toBe(6);
    expect(loaded?.cursor.nodes.act?.phase).toBe('executing');
  });

  test('a non-boundary commit updates memory without any database write', async () => {
    const { checkpoints, store } = harnessOf();
    const writer = store('thread-1', 'run-chunk');
    const snapshot = snapOf('run-chunk', 'running', 7);
    await writer.commit(snapshot, [eventOf('run-chunk', 'model.chunk', 7)], {
      kind: 'recorded',
      sequence: 7,
    });

    expect(snapshotCount('run-chunk')).toBe(0);
    expect(checkpoints.pendingOf('run-chunk')).toBeUndefined();
    expect((await writer.load())?.sequence).toBe(7);
    expect(await store('thread-1', 'run-chunk').load()).toBeNull();
  });

  test('a terminal commit neither upserts nor deletes the stored snapshot', async () => {
    const { checkpoints, store } = harnessOf();
    const writer = store('thread-1', 'run-terminal');
    await writer.commit(snapOf('run-terminal', 'running', 6), [], {
      kind: 'recorded',
      sequence: 6,
    });
    expect(checkpoints.pendingOf('run-terminal')).toBeUndefined();
    insertSnapshot({
      runId: 'run-terminal',
      sessionId: 'thread-1',
      snapshot: snapOf('run-terminal', 'running', 6),
      status: 'running',
      runtimeVersion: '0.3.0',
    });

    await writer.commit(
      snapOf('run-terminal', 'completed', 7),
      [eventOf('run-terminal', 'run.completed', 7)],
      {
        kind: 'recorded',
        sequence: 7,
      },
    );

    expect(snapshotCount('run-terminal')).toBe(1);
    expect(checkpoints.pendingOf('run-terminal')).toBeUndefined();
  });

  test('seed snapshots are memory-only', async () => {
    const { checkpoints, store } = harnessOf();
    const seeded = { ...snapOf('run-seed', 'idle'), runtimeVersion: 'seed' };
    await store('thread-1', 'run-seed').commit(seeded, [], { kind: 'recorded', sequence: 0 });
    expect(snapshotCount('run-seed')).toBe(0);
    expect(checkpoints.pendingOf('run-seed')).toBeUndefined();
  });

  test('load ignores a stored seed snapshot and falls back to replay', async () => {
    insertSnapshot({
      runId: 'run-seed-stored',
      sessionId: 'thread-1',
      snapshot: { ...snapOf('run-seed-stored', 'idle'), runtimeVersion: 'seed' },
      status: 'idle',
      runtimeVersion: 'seed',
    });
    expect(await harnessOf().store('thread-1', 'run-seed-stored').load()).toBeNull();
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
    expect(harnessOf().store('thread-1', 'run-old').load()).rejects.toThrow('not supported');
  });

  test('thread-bound state stays memory-only', async () => {
    const { checkpoints, store } = harnessOf();
    const thread = store('thread-2', null);
    await thread.commit(snapOf('run-9', 'running'), [], { kind: 'recorded', sequence: 1 });
    expect(snapshotCount('run-9')).toBe(0);
    expect(checkpoints.pendingOf('run-9')).toBeUndefined();
    expect((await thread.load())?.runId).toBe('run-9');
  });

  test('child state shares the parent checkpoint registry and persists a parked snapshot', async () => {
    const { checkpoints, store } = harnessOf();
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
    expect(checkpoints.pendingOf('spawn-1')?.engSeq).toBe(8);

    await flush(checkpoints, ['spawn-1']);
    const loaded = await store('thread-1', 'run-child-parent').child('spawn-1').load();
    expect(loaded?.runId).toBe('spawn-1');
    expect(loaded?.status).toBe('needs_input');
    expect(loaded?.cursor.interrupt?.output).toEqual(parked.cursor.interrupt?.output);
  });

  test('load repairs a dangling tool call left by a crash', async () => {
    const snapshot = snapOf('run-repair', 'running');
    snapshot.state = {
      messages: [
        { role: 'user', content: 'hi' },
        {
          role: 'assistant',
          content: '',
          toolCalls: [
            { name: 'mcp', args: { action: 'list' }, id: 'call_x' },
            { name: 'mcp', args: { action: 'check', serverId: 's1' }, id: 'call_y' },
          ],
          finishReason: 'tool-calls',
        },
      ],
    };
    insertSnapshot({
      runId: 'run-repair',
      sessionId: 'thread-1',
      snapshot,
      status: 'running',
      runtimeVersion: '0.3.0',
    });
    const loaded = await harnessOf().store('thread-1', 'run-repair').load();
    const messages = loaded?.state.messages as Array<{
      role: string;
      toolCallId?: string;
      content?: unknown;
    }>;
    expect(messages).toHaveLength(4);
    expect(messages[2]).toMatchObject({ role: 'tool', toolCallId: 'call_x', name: 'mcp' });
    expect(messages[3]).toMatchObject({ role: 'tool', toolCallId: 'call_y', name: 'mcp' });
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
    expect((await harnessOf().store('thread-1', 'run-hitl').load())?.state.messages).toHaveLength(
      2,
    );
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
