import { Injectable } from '@harnesys/brix';
import type { CreateOrgSkillBody, CreateOrgSkillResponse } from '@harnesys/contracts';
import { PluginRuntimePort } from '../../domain/plugin/plugin-runtime.port.ts';
import { OrgSkillsPort } from '../../domain/skills/org-skills.port.ts';
import { SkillsEventsPort } from '../../domain/skills/skills-events.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';

export interface CreateOrgSkillRequest {
  orgId: string;
  body: CreateOrgSkillBody;
}

@Injectable()
export class CreateOrgSkillUseCase {
  constructor(
    private readonly skills: OrgSkillsPort,
    private readonly pluginRuntime: PluginRuntimePort,
    private readonly executor: LocalExecutorPort,
    private readonly skillsEvents: SkillsEventsPort,
  ) {}

  async execute(request: CreateOrgSkillRequest): Promise<CreateOrgSkillResponse> {
    const skill = this.skills.create(request.orgId, request.body);
    this.pluginRuntime.invalidate(request.orgId);
    await this.executor.invalidateRuntime(request.orgId);
    this.skillsEvents.publish(request.orgId, { kind: 'changed', name: skill.name });
    return { skill };
  }
}
