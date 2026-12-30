import { Injectable } from '@harnesys/brix';
import type { ListOrgSkillVersionsResponse } from '@harnesys/contracts';
import { OrgSkillsPort } from '../../domain/skills/org-skills.port.ts';
import { SkillNotFoundException } from '../../domain/skills/skills.error.ts';

export interface ListOrgSkillVersionsRequest {
  orgId: string;
  name: string;
}

@Injectable()
export class ListOrgSkillVersionsUseCase {
  constructor(private readonly skills: OrgSkillsPort) {}

  async execute(request: ListOrgSkillVersionsRequest): Promise<ListOrgSkillVersionsResponse> {
    if (this.skills.detail(request.orgId, request.name) === null) {
      throw new SkillNotFoundException(`skill ${request.name} not found`);
    }
    return { versions: this.skills.listVersions(request.orgId, request.name) };
  }
}
