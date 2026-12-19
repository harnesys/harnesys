import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import {
  createThreadRepoHarness,
  ORG_1,
  type ThreadRepoHarness,
} from '../thread/thread-repository.fixture.ts';
import { EvalBenchStore } from './eval-bench.store.ts';

const BENCH_ID = '11111111-1111-4111-8111-111111111111';

function benchStore(h: ThreadRepoHarness): EvalBenchStore {
  return new EvalBenchStore(h.provider, orgTransactions());
}

describe('EvalBenchStore archive', () => {
  let home: string;
  let h: ThreadRepoHarness;

  beforeEach(async () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-eval-archive-'));
    h = createThreadRepoHarness(home);
    await benchStore(h).createBench(ORG_1, {
      id: BENCH_ID,
      title: 'Archived candidate',
      prompt: 'Say hi',
      createdByUserId: 'user-1',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
  });

  afterEach(() => {
    h.dispose();
    rmSync(home, { recursive: true, force: true });
  });

  test('excludes archived benches from the default list and includes them on request', async () => {
    const store = benchStore(h);
    expect((await store.listBenches(ORG_1)).map((item) => item.id)).toEqual([BENCH_ID]);

    const archived = await store.setBenchArchived(ORG_1, BENCH_ID, true);
    expect(archived.bench.archivedAt).not.toBeNull();
    expect(await store.listBenches(ORG_1)).toEqual([]);
    expect(
      (await store.listBenches(ORG_1, { includeArchived: true })).map((item) => item.id),
    ).toEqual([BENCH_ID]);

    const restored = await store.setBenchArchived(ORG_1, BENCH_ID, false);
    expect(restored.bench.archivedAt).toBeNull();
    expect((await store.listBenches(ORG_1)).map((item) => item.id)).toEqual([BENCH_ID]);
  });

  test('preserves idempotent archived timestamps', async () => {
    const store = benchStore(h);
    const first = await store.setBenchArchived(ORG_1, BENCH_ID, true);
    const second = await store.setBenchArchived(ORG_1, BENCH_ID, true);
    expect(second.bench.archivedAt).toBe(first.bench.archivedAt);
  });
});
