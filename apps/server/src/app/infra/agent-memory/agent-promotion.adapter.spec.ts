import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type { MemoryTraceRow, MemoryTriageVerdict } from '@harnesys/contracts';
import type { OrgExecutor } from '../memory/org-memory-consolidation.store.ts';
import { pendingPromotions, promotionCandidates } from '../memory/org-memory-promotion.store.ts';
import { listMemoryTraces } from '../memory/org-memory-trace.store.ts';
import type { SqliteOrgSession } from '../persistence/persistence-provider.ts';
import { sessionProvider } from '../persistence/sqlite/persistence-session.fixture.ts';
import {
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
  readonly executor: OrgExecutor;
  readonly adapter: AgentPromotionAdapter;
}

async function seedFact(session: SqliteOrgSession, id: string, importance: number): Promise<void> {
  await session.kysely
    .insertInto('memory_facts')
    .values({
      id,
      org_id: ORG_ID,
      agent_name: AGENT_NAME,
      scope: 'long',
      text: `fact ${id}`,
      key: null,
      thread_id: null,
      source: 'agent',
      created_at: STAMP,
      updated_at: STAMP,
      importance,
      last_accessed_at: null,
      superseded_by: null,
      archived_at: null,
      embedding: null,
      embedding_model: null,
      embed_error: null,
    })
    .execute();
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
    model: null,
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
    executor: session.kysely,
    adapter: new AgentPromotionAdapter(sessionProvider(harness.sessions), harness.store),
  };
}

describe('AgentPromotionAdapter', () => {
  let harness: PromotionHarness;

  beforeEach(async () => {
    harness = await setup();
  });

  afterEach(() => {
    harness.harness.dispose();
  });

  test('applyPromotions commits pending promotions and traces in one transaction', async () => {
    await seedFact(harness.session, 'fact-1', 9);
    await seedFact(harness.session, 'fact-2', 9);

    await harness.adapter.applyPromotions({
      orgId: ORG_ID,
      pending: [pendingOf('promo-1', 'fact-1'), pendingOf('promo-2', 'fact-2')],
      traces: [traceOf('trace-1', 'fact-1', 'promoted'), traceOf('trace-2', 'fact-2', 'dropped')],
    });

    const pending = await pendingPromotions(harness.executor, ORG_ID, AGENT_NAME);
    expect(pending.map((row) => row.factId).sort()).toEqual(['fact-1', 'fact-2']);
    const traces = await listMemoryTraces(harness.executor, ORG_ID, AGENT_NAME, 10);
    expect(traces).toHaveLength(2);
  });

  test('a repeated promotion batch keeps one pending row and one trace per fact', async () => {
    await seedFact(harness.session, 'fact-1', 9);
    const input = {
      orgId: ORG_ID,
      pending: [pendingOf('promo-1', 'fact-1')],
      traces: [traceOf('trace-1', 'fact-1', 'promoted')],
    };
    await harness.adapter.applyPromotions(input);
    await harness.adapter.applyPromotions({
      ...input,
      pending: [pendingOf('promo-2', 'fact-1')],
      traces: [traceOf('trace-2', 'fact-1', 'dropped')],
    });

    expect(await pendingPromotions(harness.executor, ORG_ID, AGENT_NAME)).toHaveLength(1);
    const traces = await listMemoryTraces(harness.executor, ORG_ID, AGENT_NAME, 10);
    expect(traces).toHaveLength(1);
    expect(traces[0]?.verdict).toBe('dropped');
  });

  test('candidates keep the long-scope threshold, newest-first order and skip decided facts', async () => {
    await seedFact(harness.session, 'fact-old', 9);
    await seedFact(harness.session, 'fact-new', 9);
    await seedFact(harness.session, 'fact-low', 7);
    await harness.session.kysely
      .updateTable('memory_facts')
      .set({ updated_at: '2026-12-03T00:00:00.000Z' })
      .where('id', '=', 'fact-new')
      .execute();
    await harness.session.kysely
      .updateTable('memory_facts')
      .set({ scope: 'session' })
      .where('id', '=', 'fact-old')
      .execute();
    const before = await promotionCandidates(harness.executor, ORG_ID, AGENT_NAME, 8);
    expect(before.map((row) => row.id)).toEqual(['fact-new']);

    await harness.adapter.applyPromotions({
      orgId: ORG_ID,
      pending: [pendingOf('promo-1', 'fact-new')],
      traces: [traceOf('trace-1', 'fact-new', 'promoted')],
    });

    const candidates = await promotionCandidates(harness.executor, ORG_ID, AGENT_NAME, 8);
    expect(candidates).toHaveLength(0);
  });

  test('setStatus decides a pending promotion exactly once', async () => {
    await seedFact(harness.session, 'fact-1', 9);
    await harness.adapter.applyPromotions({
      orgId: ORG_ID,
      pending: [pendingOf('promo-1', 'fact-1')],
      traces: [],
    });

    const [first, second] = await Promise.all([
      harness.adapter.setStatus({
        orgId: ORG_ID,
        id: 'promo-1',
        status: 'approved',
        decidedAt: STAMP,
        decidedBy: 'user',
      }),
      harness.adapter.setStatus({
        orgId: ORG_ID,
        id: 'promo-1',
        status: 'rejected',
        decidedAt: STAMP,
        decidedBy: 'user',
      }),
    ]);
    expect([first, second].filter(Boolean)).toHaveLength(1);
    const pending = await pendingPromotions(harness.executor, ORG_ID, AGENT_NAME);
    expect(pending).toHaveLength(0);
  });

  test('deletePendingByFact removes only that fact pending rows', async () => {
    await seedFact(harness.session, 'fact-1', 9);
    await seedFact(harness.session, 'fact-2', 9);
    await harness.adapter.applyPromotions({
      orgId: ORG_ID,
      pending: [pendingOf('promo-1', 'fact-1'), pendingOf('promo-2', 'fact-2')],
      traces: [],
    });

    await harness.adapter.deletePendingByFact(ORG_ID, AGENT_NAME, 'fact-1');
    const pending = await pendingPromotions(harness.executor, ORG_ID, AGENT_NAME);
    expect(pending.map((row) => row.id)).toEqual(['promo-2']);
  });

  test('appendInstructionBlock appends once and repeats as no-op', async () => {
    await harness.session.kysely
      .insertInto('agents')
      .values({
        org_id: ORG_ID,
        id: 'agent-1',
        name: AGENT_NAME,
        role: 'worker',
        instructions: 'Base instructions.',
        created_at: STAMP,
        updated_at: STAMP,
      })
      .execute();
    const block = '## Promotions\n- [2026-12-02] promo-1: fact-1';
    expect(await harness.adapter.appendInstructionBlock(ORG_ID, AGENT_NAME, block)).toBe(true);
    const appended = await harness.executor
      .selectFrom('agents')
      .select('instructions')
      .where('org_id', '=', ORG_ID)
      .executeTakeFirstOrThrow();
    expect(appended.instructions).toBe(`Base instructions.\n\n${block}`);
    expect(await harness.adapter.appendInstructionBlock(ORG_ID, AGENT_NAME, block)).toBe(false);
  });
});
