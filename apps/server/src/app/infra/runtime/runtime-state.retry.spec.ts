import { Database } from 'bun:sqlite';
import { afterAll, describe, expect, test } from 'bun:test';
import type { Snapshot } from 'harnesys';
import { CREATE_RUN_SNAPSHOTS_SQL, CREATE_RUNS_SQL } from '../org-sqlite/org-sql.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import { PendingCheckpointSink } from './pending-checkpoint.sink.ts';
import { PendingCheckpointStore } from './pending-checkpoint.store.ts';
import { RuntimeStateStore } from './runtime-state.adapter.ts';

const ORG_ID = 'org-1';

describe('RuntimeStateStore retry normalization', () => {
  const sqlite = new Database(':memory:');
  sqlite.exec('PRAGMA foreign_keys = OFF');
  sqlite.exec(CREATE_RUNS_SQL);
  sqlite.exec(CREATE_RUN_SNAPSHOTS_SQL);
  const kysely = createBunSqliteKysely<OrgDB>(sqlite);
  const session = { kysely, kyselyReader: kysely };
  const sink = new PendingCheckpointSink(new PendingCheckpointStore(ORG_ID));

  afterAll(() => sqlite.close());

  test('a retried child snapshot resets its in-flight cursor but keeps conversation state', async () => {
    const runId = 'run-retry-child';
    const threadId = 'thread-retry-child';
    const sessionId = `${threadId}:${runId}`;
    sqlite
      .prepare(
        `INSERT INTO runs (run_id, org_id, thread_id, agent_name, status, parent_run_id, attempt, lease_epoch, last_seq, created_at, updated_at)
         VALUES (?, ?, ?, 'child', 'running', 'parent-1', 2, 1, 5, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
      )
      .run(runId, ORG_ID, threadId);
    const snapshot: Snapshot = {
      sessionId,
      runId,
      definitionHash: 'h',
      planHash: 'p',
      sequence: 5,
      status: 'running',
      runtimeVersion: '0.3.0',
      initialInput: null,
      output: { stale: true },
      state: {
        messages: [{ role: 'user', content: 'keep me' }],
        $resume: { approved: true },
        runOpGrants: { 'file:read:/repo': true },
      },
      cursor: {
        nodes: { act: { phase: 'executing', nodeExecutionId: `${runId}:act:1` } },
        budget: { steps: 3, tokens: 10, startedAt: 1 },
      },
    };
    sqlite
      .prepare(
        `INSERT INTO run_snapshots (org_id, run_id, session_id, snapshot, status, runtime_version, updated_at)
         VALUES (?, ?, ?, ?, 'running', '0.3.0', ?)`,
      )
      .run(ORG_ID, runId, sessionId, JSON.stringify(snapshot), Date.now());

    const loaded = await new RuntimeStateStore(ORG_ID, sessionId, runId, session, sink).load();

    expect(loaded?.status).toBe('idle');
    expect(loaded?.cursor.nodes).toEqual({});
    expect(loaded?.output).toBeNull();
    expect(loaded?.state.messages).toEqual([{ role: 'user', content: 'keep me' }]);
    expect(loaded?.state.$resume).toBeUndefined();
    expect(loaded?.state.runOpGrants).toEqual({ 'file:read:/repo': true });
  });
});
