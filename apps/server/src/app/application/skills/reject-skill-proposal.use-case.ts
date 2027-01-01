import { Injectable } from '@harnesys/brix';
import type { GetSkillProposalResponse } from '@harnesys/contracts';
import { OrgAudit } from '../../domain/fleet/org-audit.port.ts';
import { SkillProposalsPort } from '../../domain/skills/skill-proposals.port.ts';
import {
  SkillConflictException,
  SkillNotFoundException,
} from '../../domain/skills/skills.error.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { appendSkillAudit } from './skill-audit.ts';
import { wakeThreadAfterSkillProposalDecision } from './skill-proposal-decision.ts';

export interface RejectSkillProposalRequest {
  orgId: string;
  id: string;
  actor: string;
  note?: string;
}

@Injectable()
export class RejectSkillProposalUseCase {
  constructor(
    private readonly proposals: SkillProposalsPort,
    private readonly audit?: OrgAudit,
    private readonly executor?: LocalExecutorPort,
  ) {}

  async execute(request: RejectSkillProposalRequest): Promise<GetSkillProposalResponse> {
    const proposal = await this.proposals.get(request.orgId, request.id);
    if (proposal === undefined) {
      throw new SkillNotFoundException(`skill proposal ${request.id} not found`);
    }
    if (proposal.status !== 'pending') {
      throw new SkillConflictException(
        `skill proposal ${request.id} is already ${proposal.status}`,
      );
    }
    const decided = await this.proposals.decide(request.orgId, request.id, {
      status: 'rejected',
      decidedAt: new Date().toISOString(),
      decidedBy: request.actor,
      decidedNote: request.note?.trim() || null,
      appliedVersion: null,
    });
    await appendSkillAudit({
      audit: this.audit,
      orgId: request.orgId,
      actor: request.actor,
      action: 'skill.proposal.rejected',
      resource: `skill:${proposal.skillName}`,
    });
    await wakeThreadAfterSkillProposalDecision({
      executor: this.executor,
      orgId: request.orgId,
      proposal: decided,
      decision: 'rejected',
      ...(request.note === undefined ? {} : { note: request.note }),
    });
    return { proposal: decided };
  }
}
