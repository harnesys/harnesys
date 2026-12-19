import { Injectable } from '@harnesys/brix';
import type { AgentBundleSkill, OrgSkill } from '@harnesys/contracts';
import { PluginRuntimePort } from '../../domain/plugin/plugin-runtime.port.ts';
import { OrgSkillsPort } from '../../domain/skills/org-skills.port.ts';
import { SkillsEventsPort } from '../../domain/skills/skills-events.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';

export interface InstallBundledSkillRequest {
  orgId: string;
  skill: AgentBundleSkill;
}

export interface InstallBundledSkillResult {
  skill: OrgSkill;
  status: 'installed' | 'existing';
}

@Injectable()
export class InstallBundledSkillUseCase {
  constructor(
    private readonly skills: OrgSkillsPort,
    private readonly pluginRuntime: PluginRuntimePort,
    private readonly executor: LocalExecutorPort,
    private readonly skillsEvents: SkillsEventsPort,
  ) {}

  async execute(request: InstallBundledSkillRequest): Promise<InstallBundledSkillResult> {
    const existing = this.skills
      .list(request.orgId)
      .find((entry) => entry.name === request.skill.name);
    if (existing !== undefined) {
      return { skill: existing, status: 'existing' };
    }
    const skill = this.skills.writeSkillFiles(request.orgId, request.skill);
    this.pluginRuntime.invalidate(request.orgId);
    await this.executor.invalidateRuntime(request.orgId);
    this.skillsEvents.publish(request.orgId, { kind: 'changed', name: skill.name });
    return { skill, status: 'installed' };
  }
}
