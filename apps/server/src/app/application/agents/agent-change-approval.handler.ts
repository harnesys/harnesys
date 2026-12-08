import { Injectable } from '@harnesys/brix';
import type { ApprovalRecord } from '../../domain/approval/approval.ts';
import { ApprovalApplyPort } from '../../domain/approval/approval-apply.port.ts';
import { ApprovalApplyRegistry } from '../approvals/approval-apply.registry.ts';
import { AgentChangeApplyService } from './agent-change-apply.service.ts';

@Injectable()
export class AgentChangeApprovalHandler extends ApprovalApplyPort {
  override readonly kind = 'agent_change' as const;

  constructor(
    registry: ApprovalApplyRegistry,
    private readonly apply: AgentChangeApplyService,
  ) {
    super();
    registry.register(this);
  }

  override async assertDecidable(orgId: string, approval: ApprovalRecord): Promise<void> {
    await this.apply.assertDecidable(orgId, approval);
  }

  async applyApproved(orgId: string, approval: ApprovalRecord): Promise<void> {
    await this.apply.applyApproved(orgId, approval);
  }

  async applyDenied(orgId: string, approval: ApprovalRecord): Promise<void> {
    await this.apply.applyDenied(orgId, approval);
  }
}
