import { Injectable } from '@harnesys/brix';
import type { RollbackOrgSkillBody, UpdateOrgSkillResponse } from '@harnesys/contracts';
import { OrgAudit } from '../../domain/fleet/org-audit.port.ts';
import { PluginRuntimePort } from '../../domain/plugin/plugin-runtime.port.ts';
import { OrgSkillsPort } from '../../domain/skills/org-skills.port.ts';
import { SkillNotFoundException } from '../../domain/skills/skills.error.ts';
import { SkillsEventsPort } from '../../domain/skills/skills-events.port.ts';
import { appendSkillAudit } from './skill-audit.ts';

export interface RollbackOrgSkillRequest {
  orgId: string;
  name: string;
  body: RollbackOrgSkillBody;
  actor: string;
}

@Injectable()
export class RollbackOrgSkillUseCase {
  constructor(
    private readonly skills: OrgSkillsPort,
    private readonly pluginRuntime: PluginRuntimePort,
    private readonly skillsEvents: SkillsEventsPort,
    private readonly audit?: OrgAudit,
  ) {}

  async execute(request: RollbackOrgSkillRequest): Promise<UpdateOrgSkillResponse> {
    const target = this.skills.readVersion(request.orgId, request.name, request.body.version);
    if (target === undefined) {
      throw new SkillNotFoundException(
        `skill ${request.name} version ${request.body.version} not found`,
      );
    }
    const result = this.skills.update(
      request.orgId,
      request.name,
      {
        description: target.description,
        whenToUse: target.whenToUse ?? '',
        instructions: target.instructions,
        files: target.files,
        note: request.body.note ?? `Rolled back to version ${target.version}`,
      },
      {
        actor: request.actor,
        source: 'rollback',
        note: request.body.note ?? `Rolled back to version ${target.version}`,
      },
    );
    this.pluginRuntime.invalidateSkills(request.orgId);
    this.skillsEvents.publish(request.orgId, { kind: 'changed', name: request.name });
    await appendSkillAudit({
      audit: this.audit,
      orgId: request.orgId,
      actor: request.actor,
      action: 'skill.rolled_back',
      resource: `skill:${request.name}`,
    });
    const detail = this.skills.detail(request.orgId, request.name);
    if (detail === null) {
      throw new Error(`skill ${request.name} disappeared after rollback`);
    }
    void result;
    return detail;
  }
}
