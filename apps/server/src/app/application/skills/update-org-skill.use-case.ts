import { Injectable } from '@harnesys/brix';
import type {
  OrgSkillVersionSource,
  UpdateOrgSkillBody,
  UpdateOrgSkillResponse,
} from '@harnesys/contracts';
import { OrgAudit } from '../../domain/fleet/org-audit.port.ts';
import { PluginRuntimePort } from '../../domain/plugin/plugin-runtime.port.ts';
import { OrgSkillsPort } from '../../domain/skills/org-skills.port.ts';
import { SkillsEventsPort } from '../../domain/skills/skills-events.port.ts';
import { appendSkillAudit } from './skill-audit.ts';

export interface UpdateOrgSkillRequest {
  orgId: string;
  name: string;
  body: UpdateOrgSkillBody;
  actor: string;
  source?: OrgSkillVersionSource;
}

@Injectable()
export class UpdateOrgSkillUseCase {
  constructor(
    private readonly skills: OrgSkillsPort,
    private readonly pluginRuntime: PluginRuntimePort,
    private readonly skillsEvents: SkillsEventsPort,
    private readonly audit?: OrgAudit,
  ) {}

  async execute(request: UpdateOrgSkillRequest): Promise<UpdateOrgSkillResponse> {
    this.skills.update(request.orgId, request.name, request.body, {
      actor: request.actor,
      source: request.source ?? 'manual',
      ...(request.body.note !== undefined ? { note: request.body.note } : {}),
    });
    this.pluginRuntime.invalidateSkills(request.orgId);
    this.skillsEvents.publish(request.orgId, { kind: 'changed', name: request.name });
    await appendSkillAudit({
      audit: this.audit,
      orgId: request.orgId,
      actor: request.actor,
      action: 'skill.updated',
      resource: `skill:${request.name}`,
    });
    const detail = this.skills.detail(request.orgId, request.name);
    if (detail === null) {
      throw new Error(`skill ${request.name} disappeared after update`);
    }
    return detail;
  }
}
