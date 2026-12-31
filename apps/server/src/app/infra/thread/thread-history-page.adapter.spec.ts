// biome-ignore-all lint/style/noExcessiveLinesPerFile: thread history paging coverage stays together
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SessionEvent } from 'harnesys';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { ThreadHistoryPageAdapter } from './thread-history-page.adapter.ts';
import {
  createThreadHistoryHarness,
  type ThreadHistoryHarness,
} from './thread-history-page.fixture.ts';
import { ORG_1, ORG_2 } from './thread-repository.fixture.ts';

function seqsOf(events: SessionEvent[]): Array<number | undefined> {
  return events.map((event) => event.threadSeq);
}
const HOOK_TIMEOUT_MS = 20_000;

describe('ThreadHistoryPageAdapter', () => {
  let home: string;
  let h: ThreadHistoryHarness;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-thread-history-'));
    h = createThreadHistoryHarness(home);
  }, HOOK_TIMEOUT_MS);

  afterEach(() => {
    h.dispose();
    rmSync(home, { recursive: true, force: true });
  }, HOOK_TIMEOUT_MS);

  test('listPage returns an empty slice for a thread without events', async () => {
    await h.seedThread('thread-empty');
    const slice = await h.adapter.listPage(ORG_1, 'thread-empty', {});
    expect(slice).toMatchObject({
      events: [],
      minThreadSeq: 0,
      maxThreadSeq: 0,
      hasMoreBefore: false,
      hasMoreAfter: false,
      hiddenRunsBefore: 0,
      firstUserThreadSeq: null,
      complete: true,
    });
    expect(slice.waitingForProfileId).toBeUndefined();
  });

  test('listPage returns loose events without runs and honors beforeThreadSeq', async () => {
    await h.seedThread('thread-loose');
    h.seedLooseEvents('thread-loose', [
      [1, 'user', { text: 'one' }],
      [
        2,
        'model.usage',
        { usage: { model: 'm', promptTokens: 1, generatedTokens: 1 }, text: 'two' },
      ],
      [3, 'user', { text: 'three' }],
    ]);
    const slice = await h.adapter.listPage(ORG_1, 'thread-loose', {});
    expect(seqsOf(slice.events)).toEqual([1, 2, 3]);
    expect(slice).toMatchObject({ minThreadSeq: 1, maxThreadSeq: 3, firstUserThreadSeq: 1 });
    await expect(
      h.adapter.listPage(ORG_1, 'thread-loose', { beforeThreadSeq: 3 }),
    ).resolves.toMatchObject({
      minThreadSeq: 1,
      maxThreadSeq: 2,
      hasMoreBefore: false,
      complete: true,
    });
  });

  test('listPage returns run subtrees with boundary loose events', async () => {
    await h.seedThread('thread-page');
    h.seedRunTree('thread-page', [['run-a'], ['run-a1', 'run-a'], ['run-b']]);
    h.seedLooseEvents('thread-page', [[1, 'user', { text: 'loose' }]]);
    h.seedRunEvents('thread-page', 'run-a', [
      [2, 'user', { text: 'a1' }],
      [
        3,
        'model.usage',
        { usage: { model: 'm', promptTokens: 1, generatedTokens: 1 }, text: 'a2' },
      ],
    ]);
    h.seedRunEvents('thread-page', 'run-a1', [[4, 'user', { text: 'child' }]]);
    h.seedRunEvents('thread-page', 'run-b', [[5, 'user', { text: 'b' }]]);

    const slice = await h.adapter.listPage(ORG_1, 'thread-page', {});
    expect(seqsOf(slice.events)).toEqual([1, 2, 3, 4, 5]);
    expect(slice.events.map((event) => event.runId)).toEqual([
      undefined,
      'run-a',
      'run-a',
      'run-a1',
      'run-b',
    ]);
    expect(slice).toMatchObject({ minThreadSeq: 1, maxThreadSeq: 5, hiddenRunsBefore: 0 });
    const before = await h.adapter.listPage(ORG_1, 'thread-page', { beforeThreadSeq: 5 });
    expect(seqsOf(before.events)).toEqual([1, 2, 3, 4]);
    const atChild = await h.adapter.listPage(ORG_1, 'thread-page', { beforeThreadSeq: 4 });
    expect(seqsOf(atChild.events)).toEqual([1, 2, 3, 4]);
    const beforeRoot = await h.adapter.listPage(ORG_1, 'thread-page', { beforeThreadSeq: 2 });
    expect(seqsOf(beforeRoot.events)).toEqual([1]);
  });

  test('listPage paginates roots, reports hidden runs, and keeps the first user seq', async () => {
    await h.seedThread('thread-runs');
    h.seedRunTree('thread-runs', [['run-1'], ['run-2'], ['run-3']]);
    h.seedRunEvents('thread-runs', 'run-1', [
      [1, 'model.usage', { usage: { model: 'm', promptTokens: 1, generatedTokens: 1 }, text: 'a' }],
    ]);
    h.seedRunEvents('thread-runs', 'run-2', [[2, 'user', { text: 'b' }]]);
    h.seedRunEvents('thread-runs', 'run-3', [
      [3, 'model.usage', { usage: { model: 'm', promptTokens: 1, generatedTokens: 1 }, text: 'c' }],
    ]);

    const slice = await h.adapter.listPage(ORG_1, 'thread-runs', { limitRuns: 2 });
    expect(seqsOf(slice.events)).toEqual([2, 3]);
    expect(slice).toMatchObject({
      minThreadSeq: 2,
      maxThreadSeq: 3,
      hasMoreBefore: true,
      hiddenRunsBefore: 1,
      firstUserThreadSeq: 2,
      complete: true,
    });
  });

  test('listPage trims whole oldest run groups to the byte budget', async () => {
    await h.seedThread('thread-big');
    h.seedRunTree('thread-big', [['run-old'], ['run-new']]);
    const text = 'x'.repeat(800_000);
    h.seedRunEvents('thread-big', 'run-old', [[1, 'user', { text }]]);
    h.seedRunEvents('thread-big', 'run-new', [[2, 'user', { text }]]);

    const slice = await h.adapter.listPage(ORG_1, 'thread-big', {});
    expect(slice.events).toHaveLength(1);
    expect(seqsOf(slice.events)).toEqual([2]);
    expect(slice).toMatchObject({
      minThreadSeq: 2,
      maxThreadSeq: 2,
      hasMoreBefore: true,
      hiddenRunsBefore: 1,
      firstUserThreadSeq: 1,
      complete: true,
    });
  });

  test('syncSlice is exclusive after the cursor, respects limit, and orders deletions', async () => {
    await h.seedThread('thread-sync');
    h.seedRunTree('thread-sync', [['run-sync']]);
    h.seedRunEvents('thread-sync', 'run-sync', [
      [
        1,
        'model.usage',
        { usage: { model: 'm', promptTokens: 1, generatedTokens: 1 }, text: 'e1' },
      ],
      [
        2,
        'model.usage',
        { usage: { model: 'm', promptTokens: 1, generatedTokens: 1 }, text: 'e2' },
      ],
      [
        3,
        'model.usage',
        { usage: { model: 'm', promptTokens: 1, generatedTokens: 1 }, text: 'e3' },
      ],
      [
        4,
        'model.usage',
        { usage: { model: 'm', promptTokens: 1, generatedTokens: 1 }, text: 'e4' },
      ],
      [
        5,
        'model.usage',
        { usage: { model: 'm', promptTokens: 1, generatedTokens: 1 }, text: 'e5' },
      ],
    ]);
    h.seedDeletion('thread-sync', 10, 10);
    h.seedDeletion('thread-sync', 2, 3);

    const slice = await h.adapter.syncSlice(ORG_1, 'thread-sync', 2, 2);
    expect(seqsOf(slice.rows)).toEqual([3, 4]);
    expect(slice.serverMax).toBe(5);
    expect(slice.deletions).toEqual([
      { from: 2, to: 3 },
      { from: 10, to: 10 },
    ]);
  });

  test('listRange is inclusive on from, exclusive on to, and flags straddling runs', async () => {
    await h.seedThread('thread-range');
    h.seedRunTree('thread-range', [['run-range'], ['run-tail']]);
    h.seedLooseEvents('thread-range', [[1, 'user', { text: 'loose' }]]);
    h.seedRunEvents('thread-range', 'run-range', [
      [2, 'user', { text: 'a' }],
      [3, 'model.usage', { usage: { model: 'm', promptTokens: 1, generatedTokens: 1 }, text: 'b' }],
      [4, 'model.usage', { usage: { model: 'm', promptTokens: 1, generatedTokens: 1 }, text: 'c' }],
    ]);
    h.seedRunEvents('thread-range', 'run-tail', [[5, 'user', { text: 'tail' }]]);

    const slice = await h.adapter.listRange(ORG_1, 'thread-range', 1, 5);
    expect(seqsOf(slice.events)).toEqual([1, 2, 3, 4]);
    expect(slice).toMatchObject({
      minThreadSeq: 1,
      maxThreadSeq: 4,
      hasMoreBefore: false,
      hasMoreAfter: false,
      hiddenRunsBefore: null,
      firstUserThreadSeq: 1,
      complete: true,
    });

    const straddling = await h.adapter.listRange(ORG_1, 'thread-range', 3, 5);
    expect(seqsOf(straddling.events)).toEqual([3, 4]);
    expect(straddling).toMatchObject({ hasMoreAfter: false, complete: false });
  });

  test('listRange reports hasMoreAfter past the event cap', async () => {
    await h.seedThread('thread-range-big');
    h.seedRunTree('thread-range-big', [['run-big']]);
    h.seedRangeEvents('thread-range-big', 'run-big', 8_001);

    const slice = await h.adapter.listRange(ORG_1, 'thread-range-big', 1, 8_002);
    expect(slice.events).toHaveLength(8_001);
    expect(slice).toMatchObject({
      minThreadSeq: 1,
      maxThreadSeq: 8_001,
      hasMoreAfter: true,
      complete: true,
    });
  }, 20_000);

  test('listAround resolves child runs to the root subtree and reports adjacent roots', async () => {
    await h.seedThread('thread-around');
    h.seedRunTree('thread-around', [['run-a'], ['run-a1', 'run-a'], ['run-b']]);
    h.seedLooseEvents('thread-around', [[1, 'user', { text: 'loose' }]]);
    h.seedRunEvents('thread-around', 'run-a', [
      [2, 'user', { text: 'a' }],
      [3, 'model.usage', { usage: { model: 'm', promptTokens: 1, generatedTokens: 1 }, text: 'b' }],
    ]);
    h.seedRunEvents('thread-around', 'run-a1', [[4, 'user', { text: 'child' }]]);
    h.seedRunEvents('thread-around', 'run-b', [[6, 'user', { text: 'newer' }]]);

    const slice = await h.adapter.listAround(ORG_1, 'thread-around', 4);
    expect(seqsOf(slice.events)).toEqual([1, 2, 3, 4]);
    expect(slice).toMatchObject({
      minThreadSeq: 1,
      maxThreadSeq: 4,
      hasMoreBefore: false,
      hasMoreAfter: true,
      hiddenRunsBefore: 0,
      firstUserThreadSeq: 1,
      complete: true,
    });
    const fromLoose = await h.adapter.listAround(ORG_1, 'thread-around', 1);
    expect(seqsOf(fromLoose.events)).toEqual([1, 2, 3, 4]);
    await expect(h.adapter.listAround(ORG_1, 'thread-around', 999)).resolves.toMatchObject({
      events: [],
      minThreadSeq: 0,
      maxThreadSeq: 0,
      hasMoreBefore: false,
      hasMoreAfter: false,
      complete: true,
    });
  });

  test('listAroundRun resolves a run id to the page around its start', async () => {
    await h.seedThread('thread-around-run');
    h.seedRunTree('thread-around-run', [['run-a'], ['run-b']]);
    h.seedRunEvents('thread-around-run', 'run-a', [
      [1, 'user', { text: 'first' }],
      [2, 'model.usage', { usage: { model: 'm', promptTokens: 1, generatedTokens: 1 }, text: 'a' }],
    ]);
    h.seedRunEvents('thread-around-run', 'run-b', [
      [3, 'user', { text: 'second' }],
      [4, 'model.usage', { usage: { model: 'm', promptTokens: 1, generatedTokens: 1 }, text: 'b' }],
    ]);

    const slice = await h.adapter.listAroundRun(ORG_1, 'thread-around-run', 'run-a');
    expect(seqsOf(slice.events)).toEqual([1, 2]);
    expect(slice).toMatchObject({ minThreadSeq: 1, maxThreadSeq: 2, hasMoreAfter: true });
    await expect(
      h.adapter.listAroundRun(ORG_1, 'thread-around-run', 'missing-run'),
    ).resolves.toMatchObject({ events: [], minThreadSeq: 0, maxThreadSeq: 0 });
  });

  test('listRunSubtree includes descendants and matching parent self-spawn markers', async () => {
    await h.seedThread('thread-subtree');
    h.seedRunTree('thread-subtree', [
      ['run-root'],
      ['run-child', 'run-root'],
      ['run-grand', 'run-child'],
    ]);
    h.seedRunEvents('thread-subtree', 'run-root', [
      [1, 'user', { text: 'root' }],
      [2, 'agent.spawned', { spawnId: 'run-child' }],
      [3, 'agent.spawned', { spawnId: 'run-other' }],
      [4, 'agent.completed', { spawnId: 'run-child' }],
    ]);
    h.seedRunEvents('thread-subtree', 'run-child', [[5, 'user', { text: 'child' }]]);
    h.seedRunEvents('thread-subtree', 'run-grand', [[6, 'user', { text: 'grand' }]]);
    h.seedRunEvents('thread-subtree', 'run-root', [[7, 'agent.failed', { spawnId: 'run-child' }]]);

    const root = await h.adapter.listRunSubtree(ORG_1, 'thread-subtree', 'run-root');
    expect(seqsOf(root)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    const child = await h.adapter.listRunSubtree(ORG_1, 'thread-subtree', 'run-child');
    expect(seqsOf(child)).toEqual([2, 4, 5, 6, 7]);
    expect(child.map((event) => event.type)).toEqual([
      'agent.spawned',
      'agent.completed',
      'user',
      'user',
      'agent.failed',
    ]);
    expect(await h.adapter.listRunSubtree(ORG_1, 'thread-subtree', 'run-missing')).toEqual([]);
  });

  test('scopes every history read to the org when both orgs share one database file', async () => {
    const sharedLayout = {
      orgDbPath: (_orgId: string) => h.repo.layout.orgDbPath(ORG_1),
      ensureOrgDir: (orgId: string) => {
        h.repo.layout.ensureOrgDir(orgId);
      },
    } as HostFsLayoutPort;
    const shared = new ThreadHistoryPageAdapter(new SqlitePersistenceProvider(sharedLayout));

    await h.seedThread('org-a-thread');
    h.seedRunTree('org-a-thread', [['org-a-run']]);
    h.seedRunEvents('org-a-thread', 'org-a-run', [[1, 'user', { text: 'a' }]]);
    h.seedLooseEvents('org-a-thread', [[2, 'user', { text: 'foreign' }]], ORG_2);
    h.seedDeletion('org-a-thread', 5, 5);

    h.repo.seedThreadRow('org-b-thread', ORG_2);
    h.seedRunTree('org-b-thread', [['org-b-run']], ORG_2);
    h.seedRunEvents('org-b-thread', 'org-b-run', [[1, 'user', { text: 'b' }]], ORG_2);
    h.seedDeletion('org-b-thread', 1, 1, ORG_2);

    const orgA = await shared.listPage(ORG_1, 'org-a-thread', {});
    expect(seqsOf(orgA.events)).toEqual([1]);
    expect(await shared.listPage(ORG_1, 'org-b-thread', {})).toMatchObject({
      events: [],
      minThreadSeq: 0,
      maxThreadSeq: 0,
    });
    expect(seqsOf((await shared.listPage(ORG_2, 'org-b-thread', {})).events)).toEqual([1]);

    const syncA = await shared.syncSlice(ORG_1, 'org-a-thread', 0, 10);
    expect(seqsOf(syncA.rows)).toEqual([1]);
    expect(syncA.deletions).toEqual([{ from: 5, to: 5 }]);
    const syncB = await shared.syncSlice(ORG_2, 'org-b-thread', 0, 10);
    expect(seqsOf(syncB.rows)).toEqual([1]);
    expect(syncB.deletions).toEqual([{ from: 1, to: 1 }]);
    expect(seqsOf((await shared.syncSlice(ORG_2, 'org-a-thread', 0, 10)).rows)).toEqual([2]);

    expect(await shared.listRunSubtree(ORG_1, 'org-a-thread', 'org-b-run')).toEqual([]);
    expect(seqsOf(await shared.listRunSubtree(ORG_2, 'org-b-thread', 'org-b-run'))).toEqual([1]);
    expect(await shared.listAround(ORG_2, 'org-a-thread', 1)).toMatchObject({
      events: [],
      minThreadSeq: 0,
      maxThreadSeq: 0,
    });
    expect(await shared.listRange(ORG_1, 'org-b-thread', 1, 10)).toMatchObject({
      events: [],
      complete: true,
    });
    expect(await shared.listToolEvents(ORG_2, 'org-a-thread')).toEqual([]);
  });
});
