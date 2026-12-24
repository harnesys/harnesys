import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type { MemoryScopeId } from 'harnesys';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { AgentPromotionAdapter } from '../../infra/agent-memory/agent-promotion.adapter.ts';
import { sessionProvider } from '../../infra/persistence/sqlite/persistence-session.fixture.ts';
import {
  createOrgTransactionHarness,
  type OrgTransactionHarness,
} from '../../infra/persistence/transaction/org-transaction.fixture.ts';
import { FakeEmbeddings } from '../../infra/runtime/packs/org-semantic.port.fixture.ts';
import { OrgSemanticPort } from '../../infra/runtime/packs/org-semantic.port.ts';
import { ApprovePromotionUseCase } from './approve-promotion.use-case.ts';

const ORG_ID = 'org-1';
const AGENT_ID = 'agent-1';
const AGENT_NAME = 'Memo Probe';
const STAMP = '2026-12-24T10:00:00.000Z';
const SCOPE: MemoryScopeId = { orgId: ORG_ID, agentName: AGENT_NAME, threadId: 'thread-1' };

class SingleAgentRegistry extends AgentRegistryPort {
  async list(): Promise<AgentRecord[]> {
    return [];
  }
  async findById(): Promise<AgentRecord | undefined> {
    return { id: AGENT_ID, orgId: ORG_ID, name: AGENT_NAME } as AgentRecord;
  }
  async findByName(): Promise<AgentRecord | undefined> {
    return undefined;
  }
  async insert(record: AgentRecord): Promise<AgentRecord> {
    return record;
  }
  async update(): Promise<AgentRecord> {
    throw new Error('not used');
  }
  async delete(): Promise<void> {}
}

describe('ApprovePromotionUseCase fact visibility', () => {
  let harness: OrgTransactionHarness;

  beforeEach(async () => {
    harness = await createOrgTransactionHarness([ORG_ID]);
  });

  afterEach(() => {
    unbindOrgTransactions();
    harness.dispose();
  });

  test('approve hides the fact from projection and search until list(includeArchived)', async () => {
    const session = harness.sessionOf(ORG_ID);
    await session.kysely
      .insertInto('agents')
      .values({
        org_id: ORG_ID,
        id: AGENT_ID,
        name: AGENT_NAME,
        role: 'worker',
        instructions: 'Base instructions.',
        created_at: STAMP,
        updated_at: STAMP,
      })
      .execute();
    bindOrgTransactions(harness.store);
    const provider = sessionProvider(harness.sessions);
    const semantic = new OrgSemanticPort(provider, new FakeEmbeddings(true));
    const promotions = new AgentPromotionAdapter(provider, harness.store);
    const saved = await semantic.upsert(SCOPE, {
      scope: 'long',
      text: 'kubernetes deploys on Tuesdays',
      key: 'deploy-topic',
      source: 'agent',
    });
    await promotions.applyPromotions({
      orgId: ORG_ID,
      pending: [
        {
          id: 'promo-1',
          orgId: ORG_ID,
          agentName: AGENT_NAME,
          factId: saved.id,
          createdAt: STAMP,
        },
      ],
      traces: [],
    });
    const useCase = new ApprovePromotionUseCase(promotions, new SingleAgentRegistry());
    await useCase.execute({ orgId: ORG_ID, agentId: AGENT_ID, promotionId: 'promo-1' });

    expect(await semantic.list(SCOPE, { scope: 'long' })).toEqual([]);
    expect(await semantic.search(SCOPE, { query: 'kubernetes', topK: 5 })).toEqual([]);
    expect(
      await semantic.projectForWindow(SCOPE, {
        scopes: ['long'],
        limit: 20,
        budgetTokens: 10000,
      }),
    ).not.toContain('kubernetes deploys on Tuesdays');
    expect((await semantic.list(SCOPE, { includeArchived: true })).map((row) => row.id)).toEqual([
      saved.id,
    ]);

    const promotion = await session.kysely
      .selectFrom('memory_promotions')
      .select(['instruction_block', 'status'])
      .where('id', '=', 'promo-1')
      .executeTakeFirstOrThrow();
    expect(promotion.status).toBe('approved');
    expect(promotion.instruction_block).toContain('kubernetes deploys on Tuesdays');
    expect(promotion.instruction_block).not.toContain('promo-1');
    expect((await semantic.get(SCOPE, { id: 'promo-1' }))?.id).toBe(saved.id);
    const fact = await session.kysely
      .selectFrom('memory_facts')
      .select('promoted_at')
      .where('id', '=', saved.id)
      .executeTakeFirstOrThrow();
    expect(fact.promoted_at).not.toBeNull();
  });
});
