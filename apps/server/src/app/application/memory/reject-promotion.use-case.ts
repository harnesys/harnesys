import { EntityNotFoundException, Injectable } from '@harnesys/brix';
import { AgentPromotionStorePort } from '../../domain/agent/agent-memory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { requireAgent } from '../agents/agent.helpers.ts';
import type {
  PromotionDecisionRequest,
  PromotionDecisionResult,
} from './approve-promotion.use-case.ts';

@Injectable()
export class RejectPromotionUseCase {
  constructor(
    private readonly promotions: AgentPromotionStorePort,
    private readonly agents: AgentRegistryPort,
  ) {}

  async execute(request: PromotionDecisionRequest): Promise<PromotionDecisionResult> {
    const agent = await requireAgent(this.agents, request.orgId, request.agentId);
    const pending = await this.promotions.pending(request.orgId, agent.name);
    const record = pending.find((row) => row.id === request.promotionId);
    if (record === undefined) {
      throw new EntityNotFoundException('Memory promotion not found or already decided', {
        promotionId: request.promotionId,
      });
    }
    const decided = await this.promotions.setStatus({
      orgId: request.orgId,
      id: record.id,
      status: 'rejected',
      decidedAt: new Date().toISOString(),
      decidedBy: 'user',
    });
    if (!decided) {
      throw new EntityNotFoundException('Memory promotion not found or already decided', {
        promotionId: request.promotionId,
      });
    }
    return { id: record.id, status: 'rejected' };
  }
}
