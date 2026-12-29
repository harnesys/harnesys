import { EntityNotFoundException, Injectable } from '@harnesys/brix';
import { promotionEntryOf } from 'harnesys';
import { MemoryConflictException } from '../../domain/agent/agent-memory.error.ts';
import type { PromotionFactRow } from '../../domain/agent/agent-memory.port.ts';
import { AgentPromotionStorePort } from '../../domain/agent/agent-memory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { DatabaseBusyException } from '../../domain/persistence/transaction.error.ts';
import { Transactional } from '../../domain/persistence/transactional.decorator.ts';
import { requireAgent } from '../agents/agent.helpers.ts';

function mapPromotionWriteError(error: unknown): unknown {
  return error instanceof DatabaseBusyException
    ? new MemoryConflictException('database busy, retry promotion approval')
    : error;
}

export interface PromotionDecisionRequest {
  orgId: string;
  agentId: string;
  promotionId: string;
}

export interface PromotionDecisionResult {
  id: string;
  status: 'approved' | 'rejected';
}

@Injectable()
export class ApprovePromotionUseCase {
  constructor(
    private readonly promotions: AgentPromotionStorePort,
    private readonly agents: AgentRegistryPort,
  ) {}

  @Transactional({ mapError: mapPromotionWriteError })
  async execute(request: PromotionDecisionRequest): Promise<PromotionDecisionResult> {
    const agent = await requireAgent(this.agents, request.orgId, request.agentId);
    const record = await this.pendingRecordOf(request, agent.name);
    const now = new Date().toISOString();
    const block = promotionEntryOf({
      id: record.id,
      date: now.slice(0, 10),
      text: record.text,
    });
    const decided = await this.promotions.setStatus({
      orgId: request.orgId,
      id: record.id,
      status: 'approved',
      decidedAt: now,
      decidedBy: 'user',
      instructionBlock: block,
    });
    if (!decided) {
      throw new EntityNotFoundException('Memory promotion not found or already decided', {
        promotionId: request.promotionId,
      });
    }
    await this.promotions.markFactPromoted(request.orgId, agent.name, record.factId, now);
    await this.promotions.appendInstructionBlock(request.orgId, agent.name, block);
    return { id: record.id, status: 'approved' };
  }

  private async pendingRecordOf(
    request: PromotionDecisionRequest,
    agentName: string,
  ): Promise<PromotionFactRow> {
    const pending = await this.promotions.pending(request.orgId, agentName);
    const record = pending.find((row) => row.id === request.promotionId);
    if (record === undefined) {
      throw new EntityNotFoundException('Memory promotion not found or already decided', {
        promotionId: request.promotionId,
      });
    }
    return record;
  }
}
