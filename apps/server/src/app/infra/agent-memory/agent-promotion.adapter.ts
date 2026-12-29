import { Injectable } from '@harnesys/brix';
import { MemoryConflictException } from '../../domain/agent/agent-memory.error.ts';
import type {
  PromotionApplyInput,
  PromotionCandidate,
  PromotionFactRow,
  PromotionPendingSummary,
  PromotionStatusInput,
} from '../../domain/agent/agent-memory.port.ts';
import { AgentPromotionStorePort } from '../../domain/agent/agent-memory.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import {
  appendPromotionInstructionBlock,
  decidePromotion,
  deletePendingPromotionByFact,
  insertPromotionPending,
  markFactPromoted,
  type OrgExecutor,
  pendingPromotionSummary,
  pendingPromotions,
  promotionCandidates,
} from '../memory/org-memory-promotion.store.ts';
import { recordMemoryTraces } from '../memory/org-memory-trace.store.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { isDatabaseBusy } from '../persistence/db-constraint.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';

@Injectable()
export class AgentPromotionAdapter extends AgentPromotionStorePort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
  ) {
    super();
  }

  async pending(orgId: string, agentName: string): Promise<PromotionFactRow[]> {
    const session = await this.provider.openOrg(orgId);
    return pendingPromotions(this.readerOf(orgId, session), orgId, agentName);
  }

  async pendingSummary(orgId: string): Promise<PromotionPendingSummary[]> {
    const session = await this.provider.openOrg(orgId);
    return pendingPromotionSummary(kyselyExecutorFor(orgId, session), orgId);
  }

  async deletePendingByFact(orgId: string, agentName: string, factId: string): Promise<void> {
    await this.transactions.runInTransaction(orgId, () =>
      deletePendingPromotionByFact(this.writerOf(orgId), orgId, agentName, factId),
    );
  }

  appendInstructionBlock(orgId: string, agentName: string, block: string): Promise<boolean> {
    return this.transactions.runInTransaction(orgId, async () => {
      try {
        return await appendPromotionInstructionBlock(this.writerOf(orgId), orgId, agentName, block);
      } catch (error) {
        if (isDatabaseBusy(error)) {
          throw new MemoryConflictException('database busy, retry promotion approval');
        }
        throw error;
      }
    });
  }

  setStatus(input: PromotionStatusInput): Promise<boolean> {
    return this.transactions.runInTransaction(input.orgId, () =>
      decidePromotion(this.writerOf(input.orgId), {
        orgId: input.orgId,
        id: input.id,
        status: input.status,
        decidedAt: input.decidedAt,
        decidedBy: input.decidedBy,
        ...(input.instructionBlock === undefined
          ? {}
          : { instructionBlock: input.instructionBlock }),
      }),
    );
  }

  markFactPromoted(
    orgId: string,
    agentName: string,
    factId: string,
    promotedAt: string,
  ): Promise<void> {
    return this.transactions.runInTransaction(orgId, () =>
      markFactPromoted(this.writerOf(orgId), orgId, agentName, factId, promotedAt),
    );
  }

  async candidates(
    orgId: string,
    agentName: string,
    threshold: number,
    limit?: number,
  ): Promise<PromotionCandidate[]> {
    const session = await this.provider.openOrg(orgId);
    return promotionCandidates(
      kyselyExecutorFor(orgId, session),
      orgId,
      agentName,
      threshold,
      limit,
    );
  }

  applyPromotions(input: PromotionApplyInput): Promise<void> {
    return this.transactions.runInTransaction(input.orgId, async () => {
      const executor = this.writerOf(input.orgId);
      for (const pending of input.pending) {
        await insertPromotionPending(executor, pending);
      }
      await recordMemoryTraces(executor, input.orgId, input.traces);
    });
  }

  private readerOf(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }

  private writerOf(orgId: string): OrgExecutor {
    const executor = transactionExecutorOf(orgId);
    if (executor === undefined) {
      throw new Error(`promotion write outside a transaction for org ${orgId}`);
    }
    return executor;
  }
}
