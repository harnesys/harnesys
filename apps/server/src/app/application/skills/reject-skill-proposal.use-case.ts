import { Injectable } from '@harnesys/brix';
import type { GetSkillProposalResponse } from '@harnesys/contracts';
import { SkillProposalsPort } from '../../domain/skills/skill-proposals.port.ts';
import {
  SkillConflictException,
  SkillNotFoundException,
} from '../../domain/skills/skills.error.ts';

export interface RejectSkillProposalRequest {
  orgId: string;
  id: string;
  actor: string;
  note?: string;
}

@Injectable()
export class RejectSkillProposalUseCase {
  constructor(private readonly proposals: SkillProposalsPort) {}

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
    return { proposal: decided };
  }
}
