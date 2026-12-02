import type { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type { SqliteOrgSession } from '../../persistence/persistence-provider.ts';
import { sessionProvider } from '../../persistence/sqlite/persistence-session.fixture.ts';
import {
  createOrgTransactionHarness,
  type OrgTransactionHarness,
} from '../../persistence/transaction/org-transaction.fixture.ts';
import { OrgEpisodicPort } from './org-episodic.port.ts';

function seedThread(sqlite: Database, threadId: string, orgId: string): void {
  sqlite.run(
    `INSERT INTO threads (id, org_id, title, created_at, updated_at, last_read_at)
     VALUES (?, ?, 't', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
    [threadId, orgId],
  );
  sqlite.run(
    `INSERT INTO runs (run_id, org_id, thread_id, agent_id, agent_name, status, created_at, updated_at)
     VALUES (?, ?, ?, NULL, 'agent-1', 'completed', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
    [`${threadId}-run`, orgId, threadId],
  );
}

function seedEvent(
  sqlite: Database,
  orgId: string,
  threadId: string,
  seq: number,
  text: string,
): void {
  sqlite.run(
    `INSERT INTO run_events (org_id, run_id, seq, thread_id, thread_seq, type, timestamp, metadata)
     VALUES (?, ?, ?, ?, ?, 'message', ?, ?)`,
    [orgId, `${threadId}-run`, seq, threadId, seq, seq, JSON.stringify({ type: 'message', text })],
  );
}

describe('OrgEpisodicPort', () => {
  let harness: OrgTransactionHarness;
  let session: SqliteOrgSession;
  let port: OrgEpisodicPort;

  beforeEach(async () => {
    harness = await createOrgTransactionHarness(['org-1', 'org-9']);
    session = harness.sessionOf('org-1');
    port = new OrgEpisodicPort(sessionProvider(harness.sessions));
  });

  afterEach(() => {
    harness.dispose();
  });

  test('search finds seeded run_events text by org', async () => {
    seedThread(session.sqlite, 'thread-1', 'org-1');
    seedEvent(session.sqlite, 'org-1', 'thread-1', 1, 'the invoice is shipped');
    seedEvent(session.sqlite, 'org-1', 'thread-1', 2, 'unrelated note');
    const hits = await port.search({ orgId: 'org-1', query: 'invoice' });
    expect(hits.length).toBe(1);
    expect(hits[0]?.threadId).toBe('thread-1');
    expect(hits[0]?.seq).toBe(1);
    expect(hits[0]?.text).toBe('the invoice is shipped');
  });

  test('search filters by threadId when present', async () => {
    seedThread(session.sqlite, 'thread-1', 'org-1');
    seedThread(session.sqlite, 'thread-2', 'org-1');
    seedEvent(session.sqlite, 'org-1', 'thread-1', 1, 'deploy checklist');
    seedEvent(session.sqlite, 'org-1', 'thread-2', 1, 'deploy checklist');
    const hits = await port.search({ orgId: 'org-1', query: 'deploy', threadId: 'thread-1' });
    expect(hits.map((hit) => hit.threadId)).toEqual(['thread-1']);
  });

  test('search stays inside the org', async () => {
    seedThread(session.sqlite, 'thread-1', 'org-1');
    seedThread(session.sqlite, 'thread-9', 'org-9');
    seedEvent(session.sqlite, 'org-1', 'thread-1', 1, 'budget approved');
    seedEvent(session.sqlite, 'org-9', 'thread-9', 1, 'budget approved');
    const hits = await port.search({ orgId: 'org-1', query: 'budget' });
    expect(hits.map((hit) => hit.threadId)).toEqual(['thread-1']);
  });

  test('empty limit defaults to 20', async () => {
    seedThread(session.sqlite, 'thread-1', 'org-1');
    for (let seq = 1; seq <= 25; seq += 1) {
      seedEvent(session.sqlite, 'org-1', 'thread-1', seq, `recall entry ${seq}`);
    }
    const hits = await port.search({ orgId: 'org-1', query: 'recall' });
    expect(hits.length).toBe(20);
    expect(hits[0]?.seq).toBe(25);
    const limited = await port.search({ orgId: 'org-1', query: 'recall', limit: 5 });
    expect(limited.length).toBe(5);
  });

  test('index is a no-op over stored events', async () => {
    seedThread(session.sqlite, 'thread-1', 'org-1');
    seedEvent(session.sqlite, 'org-1', 'thread-1', 1, 'keep me');
    await expect(
      port.index?.({ orgId: 'org-1', threadId: 'thread-1', fromSeq: 0, toSeq: 1 }),
    ).resolves.toBeUndefined();
    const hits = await port.search({ orgId: 'org-1', query: 'keep me' });
    expect(hits.length).toBe(1);
  });
});
