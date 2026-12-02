import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type { SqliteOrgSession } from '../persistence/persistence-provider.ts';
import {
  createOrgTransactionHarness,
  type OrgTransactionHarness,
} from '../persistence/transaction/org-transaction.fixture.ts';
import {
  consolidationAlreadyApplied,
  findConsolidationCursor,
  saveConsolidationCursor,
} from './org-memory-consolidation.store.ts';

const ORG_ID = 'org-1';
const AGENT_NAME = 'agent-1';
const THREAD_ID = 'thread-1';

describe('memory consolidation cursor', () => {
  let harness: OrgTransactionHarness;
  let session: SqliteOrgSession;

  beforeEach(async () => {
    harness = await createOrgTransactionHarness([ORG_ID]);
    session = harness.sessionOf(ORG_ID);
  });

  afterEach(() => {
    harness.dispose();
  });

  test('find returns undefined without a saved cursor', async () => {
    expect(
      await findConsolidationCursor(session.kysely, ORG_ID, AGENT_NAME, THREAD_ID),
    ).toBeUndefined();
  });

  test('save then find roundtrips the cursor and overwrites by primary key', async () => {
    await saveConsolidationCursor(session.kysely, {
      orgId: ORG_ID,
      agentName: AGENT_NAME,
      threadId: THREAD_ID,
      lastRunId: 'run-1',
      lastSeq: 10,
      updatedAt: '2026-10-23T00:00:00.000Z',
    });
    expect(await findConsolidationCursor(session.kysely, ORG_ID, AGENT_NAME, THREAD_ID)).toEqual({
      orgId: ORG_ID,
      agentName: AGENT_NAME,
      threadId: THREAD_ID,
      lastRunId: 'run-1',
      lastSeq: 10,
      updatedAt: '2026-10-23T00:00:00.000Z',
    });

    await saveConsolidationCursor(session.kysely, {
      orgId: ORG_ID,
      agentName: AGENT_NAME,
      threadId: THREAD_ID,
      lastRunId: 'run-2',
      lastSeq: 99,
      updatedAt: '2026-10-23T01:00:00.000Z',
    });
    expect(
      await findConsolidationCursor(session.kysely, ORG_ID, AGENT_NAME, THREAD_ID),
    ).toMatchObject({ lastRunId: 'run-2', lastSeq: 99 });
  });

  test('the same trigger is detected as already applied', () => {
    const cursor = {
      orgId: ORG_ID,
      agentName: AGENT_NAME,
      threadId: THREAD_ID,
      lastRunId: 'run-1',
      lastSeq: 10,
      updatedAt: '2026-10-23T00:00:00.000Z',
    };
    expect(consolidationAlreadyApplied(cursor, { ...cursor, lastSeq: 10 })).toBe(true);
    expect(consolidationAlreadyApplied(cursor, { ...cursor, lastSeq: 9 })).toBe(true);
    expect(consolidationAlreadyApplied(cursor, { ...cursor, lastSeq: 11 })).toBe(false);
    expect(consolidationAlreadyApplied(cursor, { ...cursor, lastRunId: 'run-2' })).toBe(false);
  });
});
