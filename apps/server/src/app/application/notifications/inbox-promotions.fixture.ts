import type {
  PromotionApplyInput,
  PromotionCandidate,
  PromotionFactRow,
  PromotionPendingSummary,
} from '../../domain/agent/agent-memory.port.ts';
import { AgentPromotionStorePort } from '../../domain/agent/agent-memory.port.ts';

const ORG = 'org-1';

export class InboxPromotions extends AgentPromotionStorePort {
  summaries: PromotionPendingSummary[] = [];

  async pending(): Promise<PromotionFactRow[]> {
    return [];
  }

  async pendingSummary(orgId: string): Promise<PromotionPendingSummary[]> {
    return orgId === ORG ? this.summaries : [];
  }

  async deletePendingByFact(): Promise<void> {}
  async appendInstructionBlock(): Promise<boolean> {
    return true;
  }
  async setStatus(): Promise<boolean> {
    return true;
  }
  async markFactPromoted(): Promise<void> {}
  async candidates(): Promise<PromotionCandidate[]> {
    return [];
  }
  async applyPromotions(_input: PromotionApplyInput): Promise<void> {}
}
