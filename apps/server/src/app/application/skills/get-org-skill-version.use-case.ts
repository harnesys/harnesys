import { Injectable } from '@harnesys/brix';
import type { GetOrgSkillVersionResponse } from '@harnesys/contracts';
import { OrgSkillsPort } from '../../domain/skills/org-skills.port.ts';
import { SkillNotFoundException } from '../../domain/skills/skills.error.ts';

export interface GetOrgSkillVersionRequest {
  orgId: string;
  name: string;
  version: number;
}

@Injectable()
export class GetOrgSkillVersionUseCase {
  constructor(private readonly skills: OrgSkillsPort) {}

  async execute(request: GetOrgSkillVersionRequest): Promise<GetOrgSkillVersionResponse> {
    const version = this.skills.readVersion(request.orgId, request.name, request.version);
    if (version === undefined) {
      throw new SkillNotFoundException(
        `skill ${request.name} version ${request.version} not found`,
      );
    }
    return { version };
  }
}
