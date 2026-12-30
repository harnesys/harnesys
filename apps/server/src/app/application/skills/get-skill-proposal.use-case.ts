import { Injectable } from '@harnesys/brix';
import type { GetSkillProposalResponse } from '@harnesys/contracts';
import { SkillProposalsPort } from '../../domain/skills/skill-proposals.port.ts';
import { SkillNotFoundException } from '../../domain/skills/skills.error.ts';

export interface GetSkillProposalRequest {
  orgId: string;
  id: string;
}

@Injectable()
export class GetSkillProposalUseCase {
  constructor(private readonly proposals: SkillProposalsPort) {}

  async execute(request: GetSkillProposalRequest): Promise<GetSkillProposalResponse> {
    const proposal = await this.proposals.get(request.orgId, request.id);
    if (proposal === undefined) {
      throw new SkillNotFoundException(`skill proposal ${request.id} not found`);
    }
    return { proposal };
  }
}
