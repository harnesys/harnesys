import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { promotionEntryOf } from 'harnesys';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type {
  PromotionApplyInput,
  PromotionCandidate,
  PromotionDecision,
  PromotionFactRow,
  PromotionPendingSummary,
} from '../../domain/agent/agent-memory.port.ts';
import { AgentPromotionStorePort } from '../../domain/agent/agent-memory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { ApprovePromotionUseCase } from './approve-promotion.use-case.ts';

const ORG_ID = 'org-1';
const AGENT_ID = 'agent-1';
const AGENT_NAME = 'Memo Probe';
const CREATED_AT = '2026-12-24T10:00:00.000Z';

class PassThroughTransactionPort extends OrgTransactionPort {
  override async runInTransaction<T>(_orgId: string, work: () => Promise<T>): Promise<T> {
    return await work();
  }
  override afterCommit(): void {}
}

class FakePromotions extends AgentPromotionStorePort {
  readonly pendingRows: PromotionFactRow[] = [
    { id: 'promo-1', factId: 'fact-1', text: 'Prefers tea.', createdAt: CREATED_AT },
  ];
  decidedBlock: string | undefined;
  promotedFactId: string | undefined;
  promotedAt: string | undefined;
  appendedBlock: string | undefined;

  async pending(): Promise<PromotionFactRow[]> {
    return this.pendingRows;
  }
  async pendingSummary(): Promise<PromotionPendingSummary[]> {
    return [];
  }
  async deletePendingByFact(): Promise<void> {}
  async appendInstructionBlock(
    _orgId: string,
    _agentName: string,
    block: string,
  ): Promise<boolean> {
    this.appendedBlock = block;
    return true;
  }
  async setStatus(
    _orgId: string,
    _id: string,
    _status: PromotionDecision,
    _decidedAt: string,
    _decidedBy: string,
    instructionBlock?: string,
  ): Promise<boolean> {
    this.decidedBlock = instructionBlock;
    return true;
  }
  async markFactPromoted(
    _orgId: string,
    _agentName: string,
    factId: string,
    promotedAt: string,
  ): Promise<void> {
    this.promotedFactId = factId;
    this.promotedAt = promotedAt;
  }
  async candidates(): Promise<PromotionCandidate[]> {
    return [];
  }
  async applyPromotions(_input: PromotionApplyInput): Promise<void> {}
}

class FakeAgents extends AgentRegistryPort {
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

describe('ApprovePromotionUseCase approval', () => {
  beforeAll(() => {
    bindOrgTransactions(new PassThroughTransactionPort());
  });
  afterAll(() => {
    unbindOrgTransactions();
  });

  test('fills the stored instruction block and marks the fact promoted', async () => {
    const promotions = new FakePromotions();
    const useCase = new ApprovePromotionUseCase(promotions, new FakeAgents());
    const result = await useCase.execute({
      orgId: ORG_ID,
      agentId: AGENT_ID,
      promotionId: 'promo-1',
    });

    expect(result).toEqual({ id: 'promo-1', status: 'approved' });
    expect(promotions.decidedBlock).toBeDefined();
    expect(promotions.decidedBlock).toContain('Prefers tea.');
    expect(promotions.appendedBlock).toBe(promotions.decidedBlock);
    expect(promotions.decidedBlock).toBe(
      promotionEntryOf({
        id: 'promo-1',
        date: (promotions.promotedAt ?? '').slice(0, 10),
        text: 'Prefers tea.',
      }),
    );
    expect(promotions.promotedFactId).toBe('fact-1');
    expect(promotions.promotedAt).toBeDefined();
  });
});
