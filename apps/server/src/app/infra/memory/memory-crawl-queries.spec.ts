import type { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  createOrgTransactionHarness,
  type OrgTransactionHarness,
} from '../persistence/transaction/org-transaction.fixture.ts';
import { recentThreadIdsOf } from './memory-crawl-queries.ts';

const ORG = 'org-1';
const AGENT = 'agent-1';
const DAY_MS = 24 * 3_600_000;

function at(daysAgo: number): string {
  return new Date(Date.now() - daysAgo * DAY_MS).toISOString();
}

function seedThread(
  sqlite: Database,
  threadId: string,
  updatedAt: string,
  archivedAt: string | null = null,
): void {
  sqlite.run(
    `INSERT INTO agents (id, org_id, name, role, instructions, created_at, updated_at)
     VALUES (?, ?, ?, 'worker', '', ?, ?)
     ON CONFLICT(id) DO NOTHING`,
    [AGENT, ORG, AGENT, updatedAt, updatedAt],
  );
  sqlite.run(
    `INSERT INTO actors (id, org_id, kind, ref_id, display_name, created_at, updated_at)
     VALUES ('actor-agent', ?, 'agent', ?, ?, ?, ?)
     ON CONFLICT(id) DO NOTHING`,
    [ORG, AGENT, AGENT, updatedAt, updatedAt],
  );
  sqlite.run(
    `INSERT INTO threads (id, org_id, title, created_at, updated_at, archived_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [threadId, ORG, threadId, updatedAt, updatedAt, archivedAt],
  );
  sqlite.run(
    `INSERT INTO thread_members (org_id, thread_id, actor_id, joined_at)
     VALUES (?, ?, 'actor-agent', ?)`,
    [ORG, threadId, updatedAt],
  );
  sqlite.run(
    `INSERT INTO runs (run_id, org_id, thread_id, agent_id, agent_name, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'completed', ?, ?)`,
    [`${threadId}-run`, ORG, threadId, AGENT, AGENT, updatedAt, updatedAt],
  );
  sqlite.run(
    `INSERT INTO run_events (org_id, thread_id, thread_seq, run_id, seq, type, timestamp)
     VALUES (?, ?, 1, ?, 1, 'run.completed', 1)`,
    [ORG, threadId, `${threadId}-run`],
  );
}

function seedRating(sqlite: Database, threadId: string, actorId: string, value: 0 | 1): void {
  sqlite.run(
    `INSERT INTO actors (id, org_id, kind, ref_id, display_name, created_at, updated_at)
     VALUES (?, ?, 'user', ?, ?, ?, ?)
     ON CONFLICT(id) DO NOTHING`,
    [actorId, ORG, actorId, actorId, at(0), at(0)],
  );
  sqlite.run(
    `INSERT INTO thread_message_ratings
      (org_id, thread_id, thread_seq, actor_id, value, created_at, updated_at)
     VALUES (?, ?, 1, ?, ?, ?, ?)`,
    [ORG, threadId, actorId, value, at(0), at(0)],
  );
}

describe('recentThreadIdsOf rating priority', () => {
  let harness: OrgTransactionHarness;

  beforeEach(async () => {
    harness = await createOrgTransactionHarness([ORG]);
  });

  afterEach(() => {
    harness.dispose();
  });

  test('orders liked threads first and disliked threads last', async () => {
    const sqlite = harness.sessionOf(ORG).sqlite;
    seedThread(sqlite, 'thread-liked', at(3));
    seedThread(sqlite, 'thread-neutral', at(2));
    seedThread(sqlite, 'thread-disliked', at(1));
    seedRating(sqlite, 'thread-liked', 'rater-1', 1);
    seedRating(sqlite, 'thread-disliked', 'rater-1', 0);

    const ordered = await recentThreadIdsOf(harness.sessionOf(ORG).kysely, ORG, AGENT);
    expect(ordered).toEqual(['thread-liked', 'thread-neutral', 'thread-disliked']);
  });

  test('excludes archived threads', async () => {
    const sqlite = harness.sessionOf(ORG).sqlite;
    seedThread(sqlite, 'thread-active', at(2));
    seedThread(sqlite, 'thread-archived', at(1), at(1));

    const ids = await recentThreadIdsOf(harness.sessionOf(ORG).kysely, ORG, AGENT);
    expect(ids).toEqual(['thread-active']);
  });
});
