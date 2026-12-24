import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type { SqliteOrgSession } from '../persistence/persistence-provider.ts';
import {
  createOrgTransactionHarness,
  type OrgTransactionHarness,
} from '../persistence/transaction/org-transaction.fixture.ts';
import {
  listMemoryRetrievals,
  purgeRetrievalsBefore,
  recordMemoryRetrievals,
} from './org-memory-retrieval.store.ts';

const ORG_ID = 'org-1';
const AGENT_NAME = 'agent-1';

describe('memory retrievals store', () => {
  let harness: OrgTransactionHarness;
  let session: SqliteOrgSession;

  beforeEach(async () => {
    harness = await createOrgTransactionHarness([ORG_ID]);
    session = harness.sessionOf(ORG_ID);
  });

  afterEach(() => {
    harness.dispose();
  });

  test('records project/search/get rows and lists newest first', async () => {
    await recordMemoryRetrievals(session.kysely, {
      orgId: ORG_ID,
      agentName: AGENT_NAME,
      threadId: 'thread-1',
      runId: 'run-1',
      kind: 'project',
      queryHash: 'hash-1',
      entries: [
        { factId: 'fact-1', score: 0.8, similarity: 0.7, rank: 1, shown: true },
        { factId: 'fact-2', rank: 2, shown: false },
      ],
    });
    await recordMemoryRetrievals(session.kysely, {
      orgId: ORG_ID,
      agentName: AGENT_NAME,
      kind: 'search',
      queryHash: 'hash-2',
      entries: [{ factId: 'fact-1', score: 0.9, rank: 1, shown: true }],
    });
    await recordMemoryRetrievals(session.kysely, {
      orgId: ORG_ID,
      agentName: AGENT_NAME,
      kind: 'get',
      queryHash: 'hash-3',
      entries: [{ factId: 'fact-2', rank: 1, shown: true }],
    });
    const rows = await listMemoryRetrievals(session.kysely, ORG_ID, AGENT_NAME, { limit: 10 });
    expect(rows).toHaveLength(4);
    expect(new Set(rows.map((row) => row.kind))).toEqual(new Set(['project', 'search', 'get']));
    const projected = rows.find((row) => row.factId === 'fact-2' && row.kind === 'project');
    expect(projected).toMatchObject({ shown: 0, rank: 2, score: null });
    expect((rows[0]?.createdAt ?? '') >= (rows.at(-1)?.createdAt ?? '')).toBe(true);
  });

  test('filters by since and purges by retention cutoff', async () => {
    await recordMemoryRetrievals(session.kysely, {
      orgId: ORG_ID,
      agentName: AGENT_NAME,
      kind: 'search',
      queryHash: 'hash',
      entries: [{ factId: 'fact-1', rank: 1, shown: true }],
    });
    const removed = await purgeRetrievalsBefore(
      session.kysely,
      ORG_ID,
      '2999-01-01T00:00:00.000Z',
      AGENT_NAME,
    );
    expect(removed).toBe(1);
    expect(await listMemoryRetrievals(session.kysely, ORG_ID, AGENT_NAME)).toEqual([]);
    expect(
      await listMemoryRetrievals(session.kysely, ORG_ID, AGENT_NAME, {
        since: '2999-01-01T00:00:00.000Z',
      }),
    ).toEqual([]);
  });
});
