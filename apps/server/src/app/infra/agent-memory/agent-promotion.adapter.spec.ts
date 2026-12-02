import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import type { MemoryTraceRow, MemoryTriageVerdict } from '@harnesys/contracts';
import { eq } from 'drizzle-orm';
import { OrgMemoryPromotionStore } from '../memory/org-memory-promotion.store.ts';
import { OrgMemoryTraceStore } from '../memory/org-memory-trace.store.ts';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import { memoryFactsTable } from '../org-sqlite/schema/agent-memory.ts';
import type { SqliteOrgSession } from '../persistence/persistence-provider.ts';
import {
  captureThrown,
  createOrgTransactionHarness,
  type OrgTransactionHarness,
} from '../persistence/transaction/org-transaction.fixture.ts';
import { AgentPromotionAdapter } from './agent-promotion.adapter.ts';

const ORG_ID = 'org-1';
const AGENT_NAME = 'agent-1';
const STAMP = '2026-12-02T00:00:00.000Z';

interface PromotionHarness {
  readonly harness: OrgTransactionHarness;
  readonly session: SqliteOrgSession;
  readonly db: OrgSqliteDb;
  readonly adapter: AgentPromotionAdapter;
}

function seedFact(db: OrgSqliteDb, id: string, importance: number): void {
  db.insert(memoryFactsTable)
    .values({
      id,
      orgId: ORG_ID,
      agentName: AGENT_NAME,
      scope: 'long',
      text: `fact ${id}`,
      source: 'agent',
      importance,
      createdAt: STAMP,
      updatedAt: STAMP,
    })
    .run();
}

function pendingOf(id: string, factId: string) {
  return { id, orgId: ORG_ID, agentName: AGENT_NAME, factId, createdAt: STAMP };
}

function traceOf(id: string, factId: string, verdict: MemoryTriageVerdict): MemoryTraceRow {
  return {
    id,
    agentName: AGENT_NAME,
    factId,
    text: `fact ${factId}`,
    importance: 9,
    verdict,
    probability: null,
    threshold: 0.5,
    model: 'test / decision',
    reason: null,
    instructions: 'rubric snapshot',
    createdAt: STAMP,
  };
}

async function setup(): Promise<PromotionHarness> {
  const harness = await createOrgTransactionHarness([ORG_ID]);
  const session = harness.sessionOf(ORG_ID);
  return {
    harness,
    session,
    db: session.db,
    adapter: new AgentPromotionAdapter(harness.layout, harness.store),
  };
}

describe('AgentPromotionAdapter.applyPromotions', () => {
  let harness: PromotionHarness;

  beforeEach(async () => {
    harness = await setup();
  });

  afterEach(() => {
    harness.harness.dispose();
  });

  test('commits pending promotions and traces in one transaction', async () => {
    seedFact(harness.db, 'fact-1', 9);
    seedFact(harness.db, 'fact-2', 9);
    const spy = spyOn(harness.session.sqlite, 'prepare');
    let statements: string[] = [];
    try {
      await harness.adapter.applyPromotions({
        orgId: ORG_ID,
        pending: [pendingOf('promo-1', 'fact-1'), pendingOf('promo-2', 'fact-2')],
        traces: [traceOf('trace-1', 'fact-1', 'promoted'), traceOf('trace-2', 'fact-2', 'dropped')],
      });
      statements = spy.mock.calls.map((call) => call[0]);
    } finally {
      spy.mockRestore();
    }

    expect(statements).toContain('BEGIN IMMEDIATE');
    expect(statements.filter((sql) => sql === 'COMMIT')).toHaveLength(1);
    const pending = new OrgMemoryPromotionStore(harness.db).pendingOf(ORG_ID, AGENT_NAME);
    expect(pending.map((row) => row.factId).sort()).toEqual(['fact-1', 'fact-2']);
    const traces = new OrgMemoryTraceStore(harness.db).list(ORG_ID, AGENT_NAME, 10);
    expect(traces).toHaveLength(2);
  });

  test('rolls back promotions when a trace write fails in the same transaction', async () => {
    seedFact(harness.db, 'fact-1', 9);
    const traces = new OrgMemoryTraceStore(harness.db);
    traces.recordAll(ORG_ID, [traceOf('trace-dup', 'fact-0', 'promoted')]);

    const error = await captureThrown(() =>
      harness.adapter.applyPromotions({
        orgId: ORG_ID,
        pending: [pendingOf('promo-1', 'fact-1')],
        traces: [traceOf('trace-dup', 'fact-1', 'promoted')],
      }),
    );

    expect(error).toBeInstanceOf(Error);
    expect(String((error as Error).message)).toContain('UNIQUE');
    expect(new OrgMemoryPromotionStore(harness.db).pendingOf(ORG_ID, AGENT_NAME)).toHaveLength(0);
    const stored = traces.list(ORG_ID, AGENT_NAME, 10);
    expect(stored.map((row) => row.id)).toEqual(['trace-dup']);
  });

  test('candidates keep the long-scope threshold and newest-first order', async () => {
    seedFact(harness.db, 'fact-old', 9);
    seedFact(harness.db, 'fact-new', 9);
    seedFact(harness.db, 'fact-low', 7);
    harness.db
      .update(memoryFactsTable)
      .set({ updatedAt: '2026-12-03T00:00:00.000Z' })
      .where(eq(memoryFactsTable.id, 'fact-new'))
      .run();
    harness.db
      .update(memoryFactsTable)
      .set({ scope: 'session' })
      .where(eq(memoryFactsTable.id, 'fact-old'))
      .run();

    const candidates = await harness.adapter.candidates(ORG_ID, AGENT_NAME, 8);

    expect(candidates.map((row) => row.id)).toEqual(['fact-new']);
  });
});
