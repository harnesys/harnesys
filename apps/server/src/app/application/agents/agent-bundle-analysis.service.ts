import { Injectable } from '@harnesys/brix';
import type {
  AgentBundleAnalysis,
  AgentBundleDependency,
  AgentPresetBody,
  OrgSkill,
} from '@harnesys/contracts';
import { DEFAULT_MODE_ID } from '@harnesys/contracts';
import { bundleAgentEntries, bundledSkillOf } from '../../domain/agent/agent-bundle.ts';
import {
  type BundleRequirement,
  collectBundleRequirements,
} from '../../domain/agent/agent-bundle-requirements.ts';
import type { DepartmentRecord } from '../../domain/department/department.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import type { ExecutionProfileRecord } from '../../domain/execution-profile/execution-profile.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgMcpPort } from '../../domain/mcp/org-mcp.port.ts';
import { ModePresetRegistryPort } from '../../domain/mode-presets/mode-preset-registry.port.ts';
import { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { OrgSkillsPort } from '../../domain/skills/org-skills.port.ts';
import { type SourceRecord, SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { ListPluginsUseCase } from '../plugins/list-plugins.use-case.ts';
import { ListOrgSkillsUseCase } from '../skills/list-org-skills.use-case.ts';
import {
  bundleSummary,
  conflict,
  hookWarnings,
  missing,
  ok,
  type StatusPatch,
  sameSkillFiles,
} from './agent-bundle-analysis.helpers.ts';
import { validateAgentWorkspaceRef } from './agent-workspace-ref.ts';

export interface BundleTargetCatalog {
  skillsByName: Map<string, OrgSkill>;
  orgSkillNames: Set<string>;
  mcpServerIds: Set<string>;
  pluginNames: Set<string>;
  secretKeys: Set<string>;
  sources: SourceRecord[];
  profiles: ExecutionProfileRecord[];
  departments: DepartmentRecord[];
  modeIds: Set<string>;
}

interface DependencyContext {
  orgId: string;
  bundle: AgentPresetBody;
  catalog: BundleTargetCatalog;
}

@Injectable()
export class AgentBundleAnalysisService {
  constructor(
    private readonly listSkills: ListOrgSkillsUseCase,
    private readonly listPlugins: ListPluginsUseCase,
    private readonly skills: OrgSkillsPort,
    private readonly mcp: OrgMcpPort,
    private readonly secrets: SecretStorePort,
    private readonly sources: SourceRegistryPort,
    private readonly profiles: ExecutionProfilePort,
    private readonly departments: DepartmentRegistryPort,
    private readonly modes: ModePresetRegistryPort,
    private readonly layout: HostFsLayoutPort,
    private readonly machine: MachineConfigPort,
  ) {}

  async analyze(orgId: string, bundle: AgentPresetBody): Promise<AgentBundleAnalysis> {
    const entries = bundleAgentEntries(bundle.agent);
    const catalog = await this.loadCatalog(orgId);
    const requirements = collectBundleRequirements(bundle, entries);
    const dependencies: AgentBundleDependency[] = [];
    for (const requirement of requirements) {
      dependencies.push(await this.resolveDependency(requirement, { orgId, bundle, catalog }));
    }
    const warnings = hookWarnings(entries);
    return {
      bundle: bundleSummary(bundle, entries),
      dependencies,
      warnings,
      canImport: true,
    };
  }

  private async loadCatalog(orgId: string): Promise<BundleTargetCatalog> {
    const [
      skillsResult,
      orgSkillsList,
      pluginRecords,
      secretKeys,
      sources,
      profiles,
      departments,
      modes,
    ] = await Promise.all([
      this.listSkills.execute({ orgId }),
      Promise.resolve(this.skills.list(orgId)),
      this.listPlugins.execute({ orgId }),
      this.secrets.listKeys(orgId),
      this.sources.list(orgId),
      this.profiles.list(orgId),
      this.departments.list(orgId),
      this.modes.list(orgId),
    ]);
    const mcpConfig = this.mcp.listConfig(orgId);
    return {
      skillsByName: new Map(skillsResult.skills.map((skill) => [skill.name, skill])),
      orgSkillNames: new Set(orgSkillsList.map((skill) => skill.name)),
      mcpServerIds: new Set(
        mcpConfig.servers
          .filter((server) => server.origin.kind === 'org')
          .map((server) => server.serverId),
      ),
      pluginNames: new Set(pluginRecords.map((record) => record.plugin.name)),
      secretKeys: new Set(secretKeys),
      sources,
      profiles,
      departments,
      modeIds: new Set(modes.map((mode) => mode.id)),
    };
  }

  private async resolveDependency(
    requirement: BundleRequirement,
    context: DependencyContext,
  ): Promise<AgentBundleDependency> {
    const base = {
      kind: requirement.kind,
      name: requirement.name,
      requiredBy: [...requirement.requiredBy],
      ...(requirement.detail !== undefined ? { detail: requirement.detail } : {}),
      ...(requirement.mcpServer !== undefined ? { mcpServer: requirement.mcpServer } : {}),
    };
    switch (requirement.kind) {
      case 'skill':
        return { ...base, ...(await this.skillStatus(requirement, context)) };
      case 'mcp':
        return { ...base, ...this.mcpStatus(requirement, context) };
      case 'plugin':
        return { ...base, ...this.pluginStatus(requirement, context) };
      case 'secret':
        return { ...base, ...this.secretStatus(requirement, context) };
      case 'source':
        return { ...base, ...this.sourceStatus(requirement, context) };
      case 'mode':
        return { ...base, ...this.modeStatus(requirement, context) };
      case 'executionProfile':
        return { ...base, ...this.profileStatus(requirement, context) };
      case 'department':
        return { ...base, ...this.departmentStatus(requirement, context) };
      case 'workspace':
        return { ...base, ...(await this.workspaceStatus(requirement, context)) };
    }
  }

  private async skillStatus(
    requirement: BundleRequirement,
    context: DependencyContext,
  ): Promise<StatusPatch> {
    const existing = context.catalog.skillsByName.get(requirement.name);
    const bundled = bundledSkillOf(context.bundle, requirement.name);
    if (bundled !== undefined && context.catalog.orgSkillNames.has(requirement.name)) {
      const current = this.skills.exportSkill(context.orgId, requirement.name);
      if (current !== null && !sameSkillFiles(current, bundled)) {
        return conflict(
          'resolve-skill-conflict',
          'an organization skill with this name exists with different files; the existing skill is kept',
        );
      }
      if (current !== null) {
        return ok('none', 'bundled skill matches the installed copy');
      }
    }
    if (existing !== undefined && existing.loadable !== false) {
      return ok('none', existing.description || undefined);
    }
    if (bundled === undefined) {
      return missing(
        'search-skill',
        'not installed in this organization; search the skills registry or install its source',
      );
    }
    return {
      status: 'bundled',
      action: 'install-bundled',
      detail: `${bundled.files.length} bundled file${bundled.files.length === 1 ? '' : 's'} will be installed`,
    };
  }

  private mcpStatus(requirement: BundleRequirement, context: DependencyContext): StatusPatch {
    if (context.catalog.mcpServerIds.has(requirement.name)) {
      return ok('none');
    }
    if (requirement.name.startsWith('plugin:')) {
      const plugin = requirement.name.slice('plugin:'.length).split(':')[0] ?? '';
      if (plugin.length > 0 && context.catalog.pluginNames.has(plugin)) {
        return ok('none', `provided by plugin ${plugin}`);
      }
      return missing('install-plugin', `provided by plugin ${plugin || 'unknown'}`);
    }
    if (requirement.mcpServer !== undefined) {
      return missing(
        'configure-mcp',
        'definition is included in the bundle; add it to the organization MCP servers',
      );
    }
    return missing('configure-mcp', 'not configured here and no definition is included');
  }

  private pluginStatus(requirement: BundleRequirement, context: DependencyContext): StatusPatch {
    if (context.catalog.pluginNames.has(requirement.name)) {
      return ok('none');
    }
    return missing('install-plugin', 'install the plugin in this organization');
  }

  private secretStatus(requirement: BundleRequirement, context: DependencyContext): StatusPatch {
    if (context.catalog.secretKeys.has(requirement.name)) {
      return ok('none');
    }
    return missing('provide-secret', 'add this secret or variable to the organization vault');
  }

  private sourceStatus(requirement: BundleRequirement, context: DependencyContext): StatusPatch {
    const ref = requirement.sourceRef;
    if (ref === undefined) {
      return missing('attach-source', 'source reference could not be resolved');
    }
    if (context.catalog.sources.some((source) => source.id === ref.id)) {
      return ok('none');
    }
    if (ref.name !== null) {
      const matches = context.catalog.sources.filter((source) => source.name === ref.name);
      if (matches.length === 1) {
        return ok('none', `matched existing source ${ref.name}`);
      }
      if (matches.length > 1) {
        return missing('attach-source', `multiple sources named ${ref.name}; map it manually`);
      }
      return missing('attach-source', `attach a source named ${ref.name}`);
    }
    return missing('attach-source', 'attach this source and reassign the agent');
  }

  private modeStatus(requirement: BundleRequirement, context: DependencyContext): StatusPatch {
    const id = requirement.name;
    if (id === DEFAULT_MODE_ID || context.catalog.modeIds.has(id)) {
      return ok('none');
    }
    return missing('create-mode', 'create the organization mode preset or use a local mode');
  }

  private profileStatus(requirement: BundleRequirement, context: DependencyContext): StatusPatch {
    const ref = requirement.executionProfileRef;
    if (ref === undefined) {
      return missing('create-execution-profile', 'execution profile is missing');
    }
    if (context.catalog.profiles.some((profile) => profile.id === ref.id)) {
      return ok('none');
    }
    if (ref.name !== null) {
      const matches = context.catalog.profiles.filter((profile) => profile.name === ref.name);
      if (matches.length === 1) {
        return ok('none', `matched existing profile ${ref.name}`);
      }
    }
    return missing('create-execution-profile', 'create the execution profile before running');
  }

  private departmentStatus(
    requirement: BundleRequirement,
    context: DependencyContext,
  ): StatusPatch {
    const wanted = requirement.name.toLowerCase();
    const found = context.catalog.departments.find((item) => item.name.toLowerCase() === wanted);
    return found !== undefined
      ? ok('none')
      : missing('assign-department', 'primary unit not found');
  }

  private async workspaceStatus(
    requirement: BundleRequirement,
    context: DependencyContext,
  ): Promise<StatusPatch> {
    const ref = requirement.workspaceRef;
    if (ref === undefined) {
      return missing('provide-workspace', 'workspace folder is missing');
    }
    try {
      await validateAgentWorkspaceRef(
        {
          orgId: context.orgId,
          sources: this.sources,
          layout: this.layout,
          localHostId: this.machine.get().id,
        },
        ref,
      );
      return ok('none');
    } catch (error) {
      return missing(
        'provide-workspace',
        error instanceof Error ? error.message : 'workspace folder is not available here',
      );
    }
  }
}
