import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type { SqliteOrgSession } from '../persistence/persistence-provider.ts';
import {
  createOrgTransactionHarness,
  type OrgTransactionHarness,
} from '../persistence/transaction/org-transaction.fixture.ts';
import {
  listMemoryTraces,
  MEMORY_TRACES_KEEP,
  recordMemoryTraces,
} from './org-memory-trace.store.ts';

const ORG_ID = 'org-1';

function seedRow(index: number) {
  const stamp = new Date(Date.UTC(2026, 9, 1, 0, 0, index)).toISOString();
  return {
    id: `trace-${String(index).padStart(3, '0')}`,
    agentName: 'agent-1',
    factId: `fact-${index}`,
    text: `fact ${index}`,
    importance: 8,
    verdict: 'promoted' as const,
    probability: 0.9,
    threshold: 0.5,
    model: 'openai / decision',
    reason: null,
    instructions: `rubric snapshot ${String(index)}`,
    createdAt: stamp,
  };
}

describe('memory traces', () => {
  let harness: OrgTransactionHarness;
  let session: SqliteOrgSession;

  beforeEach(async () => {
    harness = await createOrgTransactionHarness([ORG_ID]);
    session = harness.sessionOf(ORG_ID);
  });

  afterEach(() => {
    harness.dispose();
  });

  test('record inserts and list returns newest first up to the limit', async () => {
    await recordMemoryTraces(session.kysely, ORG_ID, [seedRow(1), seedRow(2)]);
    const rows = await listMemoryTraces(session.kysely, ORG_ID, 'agent-1', 1);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.factId).toBe('fact-2');
    expect(rows[0]?.verdict).toBe('promoted');
    expect(rows[0]?.threshold).toBe(0.5);
  });

  test('instructions roundtrip and rows recorded without instructions read back null', async () => {
    await recordMemoryTraces(session.kysely, ORG_ID, [
      seedRow(1),
      { ...seedRow(2), id: 'trace-2-legacy', instructions: undefined },
    ]);
    const rows = await listMemoryTraces(session.kysely, ORG_ID, 'agent-1', 10);
    expect(rows.find((row) => row.factId === 'fact-1')?.instructions).toBe('rubric snapshot 1');
    expect(rows.find((row) => row.factId === 'fact-2')?.instructions).toBeNull();
  });

  test('record prunes to the newest kept rows per agent', async () => {
    const batch = Array.from({ length: MEMORY_TRACES_KEEP + 20 }, (_, index) => seedRow(index));
    await recordMemoryTraces(session.kysely, ORG_ID, batch);
    const rows = await listMemoryTraces(session.kysely, ORG_ID, 'agent-1', 500);
    expect(rows).toHaveLength(MEMORY_TRACES_KEEP);
    expect(rows[0]?.factId).toBe(`fact-${MEMORY_TRACES_KEEP + 19}`);
    expect(rows.at(-1)?.factId).toBe('fact-20');
  });

  test('prune keeps the newest rows of other agents untouched', async () => {
    const other = { ...seedRow(1), id: 'trace-other', agentName: 'agent-2' };
    await recordMemoryTraces(
      session.kysely,
      ORG_ID,
      Array.from({ length: MEMORY_TRACES_KEEP + 5 }, (_, index) => seedRow(index)),
    );
    await recordMemoryTraces(session.kysely, ORG_ID, [other]);
    expect(await listMemoryTraces(session.kysely, ORG_ID, 'agent-1', 500)).toHaveLength(
      MEMORY_TRACES_KEEP,
    );
    expect(await listMemoryTraces(session.kysely, ORG_ID, 'agent-2', 500)).toHaveLength(1);
  });

  test('a second record for the same fact updates the single trace row', async () => {
    await recordMemoryTraces(session.kysely, ORG_ID, [seedRow(1)]);
    await recordMemoryTraces(session.kysely, ORG_ID, [
      { ...seedRow(1), id: 'trace-new', verdict: 'dropped' },
    ]);
    const rows = await listMemoryTraces(session.kysely, ORG_ID, 'agent-1', 10);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.verdict).toBe('dropped');
  });
});
