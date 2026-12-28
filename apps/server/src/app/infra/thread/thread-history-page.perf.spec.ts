import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SessionEvent } from 'harnesys';
import { openOrgSqlite } from '../org-sqlite/org-sqlite-session.ts';
import {
  createThreadHistoryHarness,
  type ThreadHistoryHarness,
} from './thread-history-page.fixture.ts';
import { ORG_1 } from './thread-repository.fixture.ts';

function seqsOf(events: SessionEvent[]): Array<number | undefined> {
  return events.map((event) => event.threadSeq);
}

function captureReaderSql(harness: ThreadHistoryHarness): string[] {
  const reader = openOrgSqlite(harness.repo.layout, ORG_1).reader;
  const queries: string[] = [];
  const originalPrepare = reader.prepare.bind(reader);
  reader.prepare = ((sql: string) => {
    queries.push(sql);
    return originalPrepare(sql);
  }) as typeof reader.prepare;
  return queries;
}

describe('ThreadHistoryPageAdapter query efficiency', () => {
  let home: string;
  let h: ThreadHistoryHarness;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-thread-history-perf-'));
    h = createThreadHistoryHarness(home);
  });

  afterEach(() => {
    h.dispose();
    rmSync(home, { recursive: true, force: true });
  });

  test('listPage does not execute a second pageRowsOf query when no extra loose rows exist', async () => {
    await h.seedThread('thread-single-fetch');
    h.seedRunTree('thread-single-fetch', [['run-a'], ['run-b']]);
    h.seedLooseEvents('thread-single-fetch', [[1, 'user', { text: 'boundary' }]]);
    h.seedRunEvents('thread-single-fetch', 'run-a', [[2, 'user', { text: 'a' }]]);
    h.seedRunEvents('thread-single-fetch', 'run-b', [[3, 'user', { text: 'b' }]]);

    const queries = captureReaderSql(h);
    const slice = await h.adapter.listPage(ORG_1, 'thread-single-fetch', {});

    expect(seqsOf(slice.events)).toEqual([1, 2, 3]);
    const pageRowFetches = queries.filter(
      (sql) => sql.includes('from "run_events"') && sql.includes('"run_events"."run_id" in'),
    );
    const looseRowFetches = queries.filter(
      (sql) =>
        sql.includes('from "run_events"') &&
        sql.includes('"run_events"."thread_seq" in') &&
        !sql.includes('"run_events"."run_id" in'),
    );
    expect(pageRowFetches).toHaveLength(1);
    expect(looseRowFetches).toHaveLength(0);
  });

  test('listPage fetches only extra loose rows (in-range and after-range) and merges them in order', async () => {
    await h.seedThread('thread-extra-loose');
    h.seedRunTree('thread-extra-loose', [['run-a'], ['run-b']]);
    h.seedLooseEvents('thread-extra-loose', [[1, 'user', { text: 'boundary' }]]);
    h.seedRunEvents('thread-extra-loose', 'run-a', [[2, 'user', { text: 'a' }]]);
    h.seedLooseEvents('thread-extra-loose', [[3, 'user', { text: 'between-runs' }]]);
    h.seedRunEvents('thread-extra-loose', 'run-b', [[4, 'user', { text: 'b' }]]);
    h.seedLooseEvents('thread-extra-loose', [[5, 'user', { text: 'after-runs' }]]);

    const queries = captureReaderSql(h);
    const slice = await h.adapter.listPage(ORG_1, 'thread-extra-loose', {});

    expect(seqsOf(slice.events)).toEqual([1, 2, 3, 4, 5]);
    expect(slice.minThreadSeq).toBe(1);
    expect(slice.maxThreadSeq).toBe(5);

    const runIdFetches = queries.filter(
      (sql) => sql.includes('from "run_events"') && sql.includes('"run_events"."run_id" in'),
    );
    const extraLooseOnlyFetches = queries.filter(
      (sql) =>
        sql.includes('from "run_events"') &&
        sql.includes('"run_events"."thread_seq" in') &&
        !sql.includes('"run_events"."run_id" in'),
    );
    expect(runIdFetches).toHaveLength(1);
    expect(extraLooseOnlyFetches).toHaveLength(1);
  });

  test('skips waitingForProfileIdOf query unless activeRun has status waiting', async () => {
    await h.seedThread('thread-completed');
    h.seedRunTree('thread-completed', [['run-done']]);
    h.seedRunEvents('thread-completed', 'run-done', [
      [1, 'placement.decided', { profileId: 'prof-stale' }],
      [2, 'user', { text: 'done' }],
    ]);

    const completedQueries = captureReaderSql(h);
    const completedSlice = await h.adapter.listPage(ORG_1, 'thread-completed', {});
    expect(completedSlice.waitingForProfileId).toBeUndefined();
    expect(completedQueries.some((sql) => sql.includes('"run_events"."type" in'))).toBe(false);

    await h.seedThread('thread-waiting');
    h.repo.seedRun({
      runId: 'run-wait',
      orgId: ORG_1,
      threadId: 'thread-waiting',
      status: 'waiting',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    h.seedRunEvents('thread-waiting', 'run-wait', [
      [1, 'user', { text: 'start' }],
      [2, 'placement.decided', { profileId: 'prof-gpu' }],
    ]);

    const waitingSlice = await h.adapter.listPage(ORG_1, 'thread-waiting', {});
    expect(waitingSlice.waitingForProfileId).toBe('prof-gpu');
    expect(await h.adapter.waitingForProfileId(ORG_1, 'thread-waiting')).toBe('prof-gpu');
  });
});
