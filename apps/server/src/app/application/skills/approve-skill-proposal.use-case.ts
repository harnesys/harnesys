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
import { UpdateOrgSkillUseCase } from './update-org-skill.use-case.ts';

export interface ApproveSkillProposalRequest {
  orgId: string;
  id: string;
  actor: string;
}

@Injectable()
export class ApproveSkillProposalUseCase {
  constructor(
    private readonly proposals: SkillProposalsPort,
    private readonly updateSkill: UpdateOrgSkillUseCase,
    private readonly audit?: OrgAudit,
    private readonly executor?: LocalExecutorPort,
  ) {}

  async execute(request: ApproveSkillProposalRequest): Promise<GetSkillProposalResponse> {
    const proposal = await this.proposals.get(request.orgId, request.id);
    if (proposal === undefined) {
      throw new SkillNotFoundException(`skill proposal ${request.id} not found`);
    }
    if (proposal.status !== 'pending') {
      throw new SkillConflictException(
        `skill proposal ${request.id} is already ${proposal.status}`,
      );
    }
    const updated = await this.updateSkill.execute({
      orgId: request.orgId,
      name: proposal.skillName,
      body: {
        ...(proposal.proposed.description !== undefined
          ? { description: proposal.proposed.description }
          : {}),
        ...(proposal.proposed.whenToUse !== undefined
          ? { whenToUse: proposal.proposed.whenToUse }
          : {}),
        ...(proposal.proposed.instructions !== undefined
          ? { instructions: proposal.proposed.instructions }
          : {}),
        ...(proposal.proposed.files !== undefined ? { files: proposal.proposed.files } : {}),
        note: `Approved skill proposal ${proposal.id}`,
      },
      actor: request.actor,
      source: 'proposal',
    });
    const decided = await this.proposals.decide(request.orgId, request.id, {
      status: 'approved',
      decidedAt: new Date().toISOString(),
      decidedBy: request.actor,
      decidedNote: null,
      appliedVersion: updated.version,
    });
    await appendSkillAudit({
      audit: this.audit,
      orgId: request.orgId,
      actor: request.actor,
      action: 'skill.proposal.approved',
      resource: `skill:${proposal.skillName}`,
    });
    await wakeThreadAfterSkillProposalDecision({
      executor: this.executor,
      orgId: request.orgId,
      proposal: decided,
      decision: 'approved',
    });
    return { proposal: decided };
  }
}
