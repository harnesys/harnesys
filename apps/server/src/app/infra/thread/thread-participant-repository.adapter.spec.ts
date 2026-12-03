import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openOrgSqlite } from '../org-sqlite/org-sqlite-session.ts';
import { threadParticipantsTable } from '../org-sqlite/schema/index.ts';
import {
  chunkThreadIds,
  THREAD_PARTICIPANT_BATCH_SIZE,
  ThreadParticipantRepositoryAdapter,
} from './thread-participant-repository.adapter.ts';
import {
  createThreadRepoHarness,
  ORG_1,
  type ThreadRepoHarness,
} from './thread-repository.fixture.ts';

const AT = '2026-01-01T00:00:00.000Z';

describe('ThreadParticipantRepositoryAdapter.listByThreads', () => {
  let home: string;
  let h: ThreadRepoHarness;
  let adapter: ThreadParticipantRepositoryAdapter;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-thread-participants-'));
    h = createThreadRepoHarness(home);
    adapter = new ThreadParticipantRepositoryAdapter(h.provider);
  });

  afterEach(() => {
    h.dispose();
    rmSync(home, { recursive: true, force: true });
  });

  test('chunks ids by a SQLite-safe batch size', () => {
    expect(THREAD_PARTICIPANT_BATCH_SIZE).toBeLessThan(1_000);
    const ids = Array.from(
      { length: THREAD_PARTICIPANT_BATCH_SIZE * 2 + 1 },
      (_, index) => `thread-${index}`,
    );

    const batches = chunkThreadIds(ids);

    expect(batches.map((batch) => batch.length)).toEqual([
      THREAD_PARTICIPANT_BATCH_SIZE,
      THREAD_PARTICIPANT_BATCH_SIZE,
      1,
    ]);
    expect(batches.flat()).toEqual(ids);
    expect(chunkThreadIds([])).toEqual([]);
  });

  test('returns nothing for an empty id list', async () => {
    expect(await adapter.listByThreads(ORG_1, [])).toEqual([]);
  });

  test('reads rows from every batch when ids exceed the parameter limit', async () => {
    const ids = Array.from(
      { length: THREAD_PARTICIPANT_BATCH_SIZE * 2 + 1 },
      (_, index) => `batch-thread-${index}`,
    );
    const seeded = [
      0,
      THREAD_PARTICIPANT_BATCH_SIZE - 1,
      THREAD_PARTICIPANT_BATCH_SIZE,
      ids.length - 1,
    ];
    const database = openOrgSqlite(h.layout, ORG_1).db;
    for (const index of seeded) {
      const threadId = ids[index] ?? '';
      h.seedThreadRow(threadId, ORG_1);
      database
        .insert(threadParticipantsTable)
        .values({
          id: `batch-participant-${index}`,
          orgId: ORG_1,
          threadId,
          provider: 'app',
          providerUserId: `batch-user-${index}`,
          displayName: `User ${index}`,
          firstSeenAt: AT,
          createdAt: AT,
          updatedAt: AT,
        })
        .run();
    }

    const rows = await adapter.listByThreads(ORG_1, ids);

    expect(rows.map((row) => row.threadId).sort()).toEqual(
      seeded.map((index) => ids[index] ?? '').sort(),
    );
  });
});
