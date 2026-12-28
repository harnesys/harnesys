import { Database } from 'bun:sqlite';
import { afterAll, describe, expect, spyOn, test } from 'bun:test';
import type { Event, Snapshot } from 'harnesys';
import { CREATE_RUN_SNAPSHOTS_SQL } from '../org-sqlite/org-sql.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import { PendingCheckpointSink } from './pending-checkpoint.sink.ts';
import { PendingCheckpointStore, pendingCheckpointOf } from './pending-checkpoint.store.ts';

const ORG_ID = 'org-1';

function snapshotOf(runId: string, sequence: number, messages: unknown[]): Snapshot {
  return {
    sessionId: 'thread-1',
    runId,
    definitionHash: 'def',
    planHash: 'plan',
    sequence,
    status: 'running',
    runtimeVersion: '0.3.0',
    initialInput: null,
    state: { messages },
    cursor: {
      nodes: { act: { phase: 'executing', nodeExecutionId: `${runId}:act:${sequence}` } },
      budget: { steps: sequence, tokens: 0, startedAt: 1 },
    },
  };
}

function boundaryEvent(runId: string, engSeq: number): Event {
  return {
    eventId: `${runId}-ev-${engSeq}`,
    type: 'tool.completed',
    timestamp: 1,
    sessionId: 'thread-1',
    runId,
    agentId: 'agent-1',
    sequence: engSeq,
    metadata: { engSeq },
  };
}

describe('PendingCheckpointStore deferred serialization', () => {
  const sqlite = new Database(':memory:');
  sqlite.exec('PRAGMA foreign_keys = OFF');
  sqlite.exec(CREATE_RUN_SNAPSHOTS_SQL);
  const kysely = createBunSqliteKysely<OrgDB>(sqlite);

  afterAll(() => {
    sqlite.close();
  });

  test('defers JSON.stringify until flush and coalesces multiple commits for the same run', async () => {
    const store = new PendingCheckpointStore(ORG_ID);
    const sink = new PendingCheckpointSink(store);
    const stringifySpy = spyOn(JSON, 'stringify');

    try {
      for (let seq = 1; seq <= 4; seq += 1) {
        sink.commit('thread-1', snapshotOf('run-coalesce', seq, [{ role: 'tool', seq }]), [
          boundaryEvent('run-coalesce', seq),
        ]);
      }
      expect(stringifySpy).not.toHaveBeenCalled();
      expect(store.pendingOf('run-coalesce')?.engSeq).toBe(4);

      const flushed = await store.flush(kysely as never, ['run-coalesce']);
      expect(flushed).toHaveLength(1);
      expect(stringifySpy).toHaveBeenCalledTimes(1);

      const row = sqlite
        .prepare('SELECT snapshot FROM run_snapshots WHERE run_id = ?')
        .get('run-coalesce') as { snapshot: string } | null;
      expect(row).not.toBeNull();
      const parsed = JSON.parse(row?.snapshot ?? '{}') as Snapshot;
      expect(parsed.sequence).toBe(4);
    } finally {
      stringifySpy.mockRestore();
    }
  });

  test('isolates pending snapshot state from later mutations to caller state/messages', async () => {
    const store = new PendingCheckpointStore(ORG_ID);
    const messages = [{ role: 'user', content: 'first' }];
    const snap = snapshotOf('run-isolated', 1, messages);
    snap.state.$resume = { ok: true };

    store.register(pendingCheckpointOf('thread-1', snap, [boundaryEvent('run-isolated', 1)]));

    // Mutate caller's state and messages array before flush.
    messages.push({ role: 'assistant', content: 'mutated later' });
    delete snap.state.$resume;
    snap.status = 'completed';

    await store.flush(kysely as never, ['run-isolated']);
    const row = sqlite
      .prepare('SELECT snapshot, status FROM run_snapshots WHERE run_id = ?')
      .get('run-isolated') as { snapshot: string; status: string };
    const parsed = JSON.parse(row.snapshot) as Snapshot;
    expect(row.status).toBe('running');
    expect(parsed.status).toBe('running');
    expect(parsed.state.$resume).toEqual({ ok: true });
    expect(parsed.state.messages).toEqual([{ role: 'user', content: 'first' }]);
  });
});
