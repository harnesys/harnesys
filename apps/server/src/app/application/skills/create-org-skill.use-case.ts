import { Injectable } from '@harnesys/brix';
import type { CreateOrgSkillBody, CreateOrgSkillResponse } from '@harnesys/contracts';
import { OrgAudit } from '../../domain/fleet/org-audit.port.ts';
import { PluginRuntimePort } from '../../domain/plugin/plugin-runtime.port.ts';
import { OrgSkillsPort } from '../../domain/skills/org-skills.port.ts';
import { SkillsEventsPort } from '../../domain/skills/skills-events.port.ts';
import { appendSkillAudit } from './skill-audit.ts';

export interface CreateOrgSkillRequest {
  orgId: string;
  body: CreateOrgSkillBody;
  actor?: string;
}

@Injectable()
export class CreateOrgSkillUseCase {
  constructor(
    private readonly skills: OrgSkillsPort,
    private readonly pluginRuntime: PluginRuntimePort,
    private readonly skillsEvents: SkillsEventsPort,
    private readonly audit?: OrgAudit,
  ) {}

  async execute(request: CreateOrgSkillRequest): Promise<CreateOrgSkillResponse> {
    const skill = this.skills.create(
      request.orgId,
      request.body,
      request.actor === undefined ? undefined : { actor: request.actor },
    );
    this.pluginRuntime.invalidateSkills(request.orgId);
    this.skillsEvents.publish(request.orgId, { kind: 'changed', name: skill.name });
    await appendSkillAudit({
      audit: this.audit,
      orgId: request.orgId,
      actor: request.actor ?? 'system',
      action: 'skill.created',
      resource: `skill:${skill.name}`,
    });
    return { skill };
  }
}
