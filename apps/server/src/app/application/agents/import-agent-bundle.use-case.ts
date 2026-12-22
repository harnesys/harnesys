import { Injectable } from '@harnesys/brix';
import {
  type AgentBundleAgent,
  type AgentBundleDependency,
  type AgentPresetBody,
  type AgentPublic,
  type ImportAgentPresetResponse,
} from '@harnesys/contracts';
import {
  assertBundleSize,
  bundleAgentEntries,
  bundledSkillOf,
} from '../../domain/agent/agent-bundle.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { ModePresetRegistryPort } from '../../domain/mode-presets/mode-preset-registry.port.ts';
import { SkillConflictException } from '../../domain/skills/skills.error.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { DeleteOrgSkillUseCase } from '../skills/delete-org-skill.use-case.ts';
import { InstallBundledSkillUseCase } from '../skills/install-bundled-skill.use-case.ts';
import { assertAgentWriteAccess } from './agent.helpers.ts';
import { AgentBundleAnalysisService } from './agent-bundle-analysis.service.ts';
import {
  buildImportBody,
  type ImportContext,
  remapHooks,
  type WorkspaceDeps,
} from './agent-bundle-import.helpers.ts';
import { CreateAgentUseCase } from './create-agent.use-case.ts';
import { DeleteAgentUseCase } from './delete-agent.use-case.ts';
import { UpdateAgentUseCase } from './update-agent.use-case.ts';

export interface ImportAgentBundleRequest {
  orgId: string;
  bundle: AgentPresetBody;
  name?: string;
  options?: { installBundledSkills?: boolean };
  principal?: Principal | null;
  parentId?: string | null;
}

interface CreatedEntry {
  node: AgentBundleAgent;
  path: string;
  agent: AgentPublic;
}

@Injectable()
export class ImportAgentBundleUseCase {
  constructor(
    private readonly agents: AgentRegistryPort,
    private readonly createAgent: CreateAgentUseCase,
    private readonly updateAgent: UpdateAgentUseCase,
    private readonly deleteAgent: DeleteAgentUseCase,
    private readonly deleteSkill: DeleteOrgSkillUseCase,
    private readonly installSkill: InstallBundledSkillUseCase,
    private readonly analysis: AgentBundleAnalysisService,
    private readonly sources: SourceRegistryPort,
    private readonly profiles: ExecutionProfilePort,
    private readonly departments: DepartmentRegistryPort,
    private readonly modes: ModePresetRegistryPort,
    private readonly layout: HostFsLayoutPort,
    private readonly machine: MachineConfigPort,
  ) {}

  async execute(request: ImportAgentBundleRequest): Promise<ImportAgentPresetResponse> {
    assertAgentWriteAccess(request.principal, request.orgId);
    assertBundleSize(request.bundle);
    bundleAgentEntries(request.bundle.agent);
    const before = await this.analysis.analyze(request.orgId, request.bundle);
    const context = await this.importContext(request.orgId);
    const installedSkills: string[] = [];
    const created: CreatedEntry[] = [];
    const sourceToNewId = new Map<string, string>();
    const workspace: WorkspaceDeps = {
      sources: this.sources,
      layout: this.layout,
      machine: this.machine,
    };
    try {
      if (request.options?.installBundledSkills !== false) {
        await this.installBundledSkills(request, before.dependencies, installedSkills, context);
      }
      await this.createTree({
        node: request.bundle.agent,
        path: request.bundle.agent.name,
        parentId: request.parentId ?? null,
        requestedName: request.name,
        orgId: request.orgId,
        principal: request.principal ?? null,
        context,
        workspace,
        created,
        sourceToNewId,
      });
      await this.applyHooks(request, created, sourceToNewId, context);
      const after = await this.analysis.analyze(request.orgId, request.bundle);
      const root = created[0];
      if (root === undefined) {
        throw new Error('agent import created no agents');
      }
      return {
        rootAgentId: root.agent.id,
        agents: created.map((entry) => entry.agent),
        installedSkills,
        dependencies: after.dependencies,
        warnings: uniqueWarnings([...before.warnings, ...context.warnings]),
      };
    } catch (error) {
      await this.rollback(request, created, installedSkills);
      throw error;
    }
  }

  private async importContext(orgId: string): Promise<ImportContext> {
    const [sources, profiles, departments, modes] = await Promise.all([
      this.sources.list(orgId),
      this.profiles.list(orgId),
      this.departments.list(orgId),
      this.modes.list(orgId),
    ]);
    return {
      orgId,
      sources,
      profiles,
      departments,
      modeIds: new Set(modes.map((mode) => mode.id)),
      warnings: [],
    };
  }

  private async installBundledSkills(
    request: ImportAgentBundleRequest,
    dependencies: readonly AgentBundleDependency[],
    installed: string[],
    context: ImportContext,
  ): Promise<void> {
    for (const dep of dependencies) {
      if (dep.kind !== 'skill' || dep.status !== 'bundled' || dep.action !== 'install-bundled') {
        continue;
      }
      const skill = bundledSkillOf(request.bundle, dep.name);
      if (skill === undefined) {
        continue;
      }
      try {
        const result = await this.installSkill.execute({ orgId: request.orgId, skill });
        if (result.status === 'installed') {
          installed.push(dep.name);
        }
      } catch (error) {
        if (error instanceof SkillConflictException) {
          context.warnings.push(`Bundled skill "${dep.name}" conflicted with an existing skill.`);
          continue;
        }
        throw error;
      }
    }
  }

  private async createTree(input: {
    node: AgentBundleAgent;
    path: string;
    parentId: string | null;
    requestedName: string | undefined;
    orgId: string;
    principal: Principal | null;
    context: ImportContext;
    workspace: WorkspaceDeps;
    created: CreatedEntry[];
    sourceToNewId: Map<string, string>;
  }): Promise<AgentPublic> {
    const body = await buildImportBody({
      node: input.node,
      path: input.path,
      parentId: input.parentId,
      requestedName: input.requestedName,
      context: input.context,
      agents: this.agents,
      workspace: input.workspace,
    });
    const agent = await this.createAgent.execute({
      orgId: input.orgId,
      body,
      principal: input.principal,
    });
    input.created.push({ node: input.node, path: input.path, agent });
    if (input.node.sourceAgentId !== undefined) {
      input.sourceToNewId.set(input.node.sourceAgentId, agent.id);
    }
    for (const child of input.node.subagents) {
      await this.createTree({
        ...input,
        node: child,
        path: `${input.path} / ${child.name}`,
        parentId: agent.id,
        requestedName: undefined,
      });
    }
    return agent;
  }

  private async applyHooks(
    request: ImportAgentBundleRequest,
    created: CreatedEntry[],
    sourceToNewId: ReadonlyMap<string, string>,
    context: ImportContext,
  ): Promise<void> {
    for (const entry of created) {
      if (entry.node.hooks.length === 0) {
        continue;
      }
      const hooks = remapHooks(
        entry.node,
        entry.path,
        entry.agent.id,
        sourceToNewId,
        context.warnings,
      );
      const originalHadOnlyAgentHooks = entry.node.hooks.every(
        (hook) => hook.handler.type === 'agent',
      );
      if (hooks.length === 0 && originalHadOnlyAgentHooks) {
        continue;
      }
      entry.agent = await this.updateAgent.execute({
        orgId: request.orgId,
        agentId: entry.agent.id,
        body: { hooks },
        principal: request.principal ?? null,
      });
    }
  }

  private async rollback(
    request: ImportAgentBundleRequest,
    created: CreatedEntry[],
    installedSkills: string[],
  ): Promise<void> {
    for (const entry of [...created].reverse()) {
      try {
        await this.deleteAgent.execute({
          orgId: request.orgId,
          agentId: entry.agent.id,
          principal: request.principal ?? null,
        });
      } catch {
        // Best-effort rollback; the original import error is rethrown.
      }
    }
    for (const name of installedSkills) {
      try {
        await this.deleteSkill.execute({ orgId: request.orgId, name });
      } catch {
        // Best-effort rollback; the original import error is rethrown.
      }
    }
  }
}

function uniqueWarnings(values: readonly string[]): string[] {
  return [...new Set(values)];
}
