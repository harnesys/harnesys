import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ThreadReadStateRepositoryAdapter } from './thread-read-state-repository.adapter.ts';
import {
  createThreadRepoHarness,
  ORG_1,
  type ThreadRepoHarness,
} from './thread-repository.fixture.ts';

let home = '';
let h: ThreadRepoHarness;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'harnesys-thread-read-'));
  h = createThreadRepoHarness(home);
});

afterEach(() => {
  h.dispose();
  rmSync(home, { recursive: true, force: true });
});

describe('ThreadReadStateRepositoryAdapter', () => {
  test('markRead keeps the latest timestamp and mute is per actor', async () => {
    h.seedUserActor('user-1', 'Ada');
    await h.adapter.insert(h.baseThread('thread-1'));
    const states = new ThreadReadStateRepositoryAdapter(h.provider);

    const first = await states.markRead(ORG_1, 'thread-1', 'user-1', '2026-01-02T00:00:00.000Z');
    expect(first.lastSeenAt).toBe('2026-01-02T00:00:00.000Z');
    expect(first.mutedAt).toBeNull();

    const older = await states.markRead(ORG_1, 'thread-1', 'user-1', '2026-01-01T00:00:00.000Z');
    expect(older.lastSeenAt).toBe('2026-01-02T00:00:00.000Z');

    const muted = await states.setMuted(ORG_1, 'thread-1', 'user-1', '2026-01-03T00:00:00.000Z');
    expect(muted.mutedAt).toBe('2026-01-03T00:00:00.000Z');
    expect((await states.find(ORG_1, 'thread-1', 'user-1'))?.mutedAt).toBe(
      '2026-01-03T00:00:00.000Z',
    );
    const unmuted = await states.setMuted(ORG_1, 'thread-1', 'user-1', null);
    expect(unmuted.mutedAt).toBeNull();
    expect(unmuted.lastSeenAt).toBe('2026-01-02T00:00:00.000Z');
  });
});
