import { Injectable } from '@harnesys/brix';
import type { ListSkillProposalsQuery, ListSkillProposalsResponse } from '@harnesys/contracts';
import { SkillProposalsPort } from '../../domain/skills/skill-proposals.port.ts';

export interface ListSkillProposalsRequest {
  orgId: string;
  query: ListSkillProposalsQuery;
}

@Injectable()
export class ListSkillProposalsUseCase {
  constructor(private readonly proposals: SkillProposalsPort) {}

  async execute(request: ListSkillProposalsRequest): Promise<ListSkillProposalsResponse> {
    return {
      proposals: await this.proposals.list(request.orgId, {
        ...(request.query.status !== undefined ? { status: request.query.status } : {}),
        ...(request.query.skillName !== undefined ? { skillName: request.query.skillName } : {}),
      }),
    };
  }
}
