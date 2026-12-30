import { Injectable } from '@harnesys/brix';
import type { GetOrgSkillResponse } from '@harnesys/contracts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { PluginRuntimePort } from '../../domain/plugin/plugin-runtime.port.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { OrgSkillsPort } from '../../domain/skills/org-skills.port.ts';
import {
  SkillNotFoundException,
  SkillReadOnlyException,
} from '../../domain/skills/skills.error.ts';
import { SkillsSeedPort } from '../../domain/skills/skills-seed.port.ts';
import { SkillsTierCachePort } from '../../domain/skills/skills-tier-cache.port.ts';
import { SourceSkillsPort } from '../../domain/skills/source-skills.port.ts';
import { SourceLocationPort } from '../../domain/source/source-location.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { buildMergedSkills } from './skills.helpers.ts';

export interface GetOrgSkillRequest {
  orgId: string;
  name: string;
}

@Injectable()
export class GetOrgSkillUseCase {
  constructor(
    readonly layout: HostFsLayoutPort,
    readonly tierCache: SkillsTierCachePort,
    readonly seed: SkillsSeedPort,
    readonly skills: OrgSkillsPort,
    readonly pluginRuntime: PluginRuntimePort,
    readonly sources: SourceRegistryPort,
    readonly sourceLocation: SourceLocationPort,
    readonly sourceSkills: SourceSkillsPort,
    readonly machine: MachineConfigPort,
    readonly orgSettings: OrgSettingsPort,
  ) {}

  async execute(request: GetOrgSkillRequest): Promise<GetOrgSkillResponse> {
    const detail = this.skills.detail(request.orgId, request.name);
    if (detail !== null) {
      return detail;
    }
    const merged = await buildMergedSkills(this, request.orgId);
    const entry = merged.find((skill) => skill.name === request.name);
    if (entry === undefined) {
      throw new SkillNotFoundException(`skill ${request.name} not found`);
    }
    if (entry.origin.kind !== 'org') {
      throw new SkillReadOnlyException(
        `skill is managed outside the organization: ${entry.origin.kind}`,
      );
    }
    throw new SkillNotFoundException(`skill ${request.name} not found`);
  }
}
