import { Injectable } from '@harnesys/brix';
import type { ActorRef, AgentPublic, UpdateAgentBody } from '@harnesys/contracts';
import { type AgentModelRef, canonicalToolNames } from 'harnesys';
import { toActorRef } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import {
  AgentConflictException,
  AgentValidationException,
} from '../../domain/agent/agent.error.ts';
import { type AgentPatch, type AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { ModePresetRegistryPort } from '../../domain/mode-presets/mode-preset-registry.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { syncAgentActor } from '../actors/agent-actor-sync.ts';
import { requireDepartment } from '../departments/department.helpers.ts';
import { DepartmentMembershipService } from '../departments/department-membership.service.ts';
import {
  assertAgentWriteAccess,
  assertAllowedAgentConfig,
  localModeIdsOf,
  requireActiveUserActor,
  requireAgent,
  stripHookConfig,
  toAgentPublic,
  validateDefaultModeId,
  validateExecutionProfileId,
  withExposureConfig,
  withSelfAdministrationConfig,
} from './agent.helpers.ts';
import { validateConfigPermissions } from './agent-change-input.ts';
import {
  assertValidGraphConfig,
  graphNeedsModelSeed,
  withSeededGraphModels,
} from './agent-graph.ts';
import { validateAgentHooks } from './agent-hooks.validation.ts';
import { type AgentWorkspaceRefDeps, validateAgentWorkspaceRef } from './agent-workspace-ref.ts';
import { withPackExplicitness } from './create-agent.use-case.ts';
import { resolveOrgDefaultModelRef } from './org-default-model.ts';

export interface UpdateAgentRequest {
  orgId: string;
  agentId: string;
  body: UpdateAgentBody;
  principal?: Principal | null;
}

@Injectable()
export class UpdateAgentUseCase {
  constructor(
    private readonly agents: AgentRegistryPort,
    private readonly departments: DepartmentRegistryPort,
    private readonly modePresets: ModePresetRegistryPort,
    private readonly profiles: ExecutionProfilePort,
    private readonly sources: SourceRegistryPort,
    private readonly layout: HostFsLayoutPort,
    private readonly machineConfig: MachineConfigPort,
    private readonly actorPort: ActorDirectoryPort,
    private readonly memberships: DepartmentMembershipService,
    private readonly transactions: OrgTransactionPort,
    private readonly settings: OrgSettingsPort,
    private readonly models: LlmModelPort,
    private readonly providers: LlmProviderPort,
  ) {}

  async execute(request: UpdateAgentRequest): Promise<AgentPublic> {
    assertAgentWriteAccess(request.principal, request.orgId);
    const agent = await requireAgent(this.agents, request.orgId, request.agentId);
    if (request.body.departmentId !== undefined && request.body.departmentId !== null) {
      await requireDepartment(this.departments, request.orgId, request.body.departmentId);
    }
    const patch = await buildUpdatePatch(
      this.agents,
      this.modePresets,
      this.profiles,
      {
        orgId: request.orgId,
        sources: this.sources,
        layout: this.layout,
        localHostId: this.machineConfig.get().id,
      },
      { request, agent },
    );
    if (request.body.ownerActorId !== undefined) {
      patch.ownerActorId =
        request.body.ownerActorId === null
          ? null
          : (await requireActiveUserActor(this.actorPort, request.orgId, request.body.ownerActorId))
              .id;
    }
    await assignHooksPatch(this.agents, request, agent, patch, () =>
      resolveOrgDefaultModelRef({
        orgId: request.orgId,
        settings: this.settings,
        models: this.models,
        providers: this.providers,
      }),
    );
    const updated = await this.transactions.runInTransaction(request.orgId, async () => {
      const row = await this.agents.update(request.orgId, request.agentId, patch);
      const current = (await this.agents.findById(request.orgId, request.agentId)) ?? row;
      const synced = await syncAgentActor(this.actorPort, request.orgId, current);
      if (request.body.departmentId === undefined) {
        return current;
      }
      await this.memberships.setPrimary({
        orgId: request.orgId,
        actorId: synced.actor.id,
        departmentId: request.body.departmentId,
      });
      return (await this.agents.findById(request.orgId, request.agentId)) ?? current;
    });
    return toAgentPublic(updated, await this.ownerRef(request.orgId, updated));
  }

  private async ownerRef(orgId: string, record: AgentRecord): Promise<ActorRef | null> {
    const ownerActorId = record.ownerActorId ?? null;
    if (ownerActorId === null) {
      return null;
    }
    const actor = await this.actorPort.findById(orgId, ownerActorId);
    return actor === null ? null : toActorRef(actor);
  }
}

async function assignHooksPatch(
  agents: AgentRegistryPort,
  request: UpdateAgentRequest,
  agent: AgentRecord,
  patch: AgentPatch,
  resolveDefaultModel: () => Promise<AgentModelRef>,
): Promise<void> {
  const body = request.body;
  if (body.hooks !== undefined) {
    const result = validateAgentHooks(body.hooks, {
      agentId: request.agentId,
      mcpServers: agent.mcpServers,
      agentIds: (await agents.list(request.orgId)).map((row) => row.id),
    });
    if (!result.ok) {
      throw new AgentValidationException('invalid agent hooks', { issues: result.issues });
    }
    patch.hooks = result.hooks;
  }
  await assignConfigPatch(agent, body, patch, resolveDefaultModel);
  if (body.tools !== undefined) {
    const config = { ...(patch.config ?? agent.config) };
    delete config.tools;
    delete config.toolsJson;
    if (body.tools !== null) {
      const parsed = canonicalToolNames(body.tools);
      if ('error' in parsed) {
        throw new AgentValidationException(`tools ${parsed.error}`);
      }
      config.toolsJson = parsed.tools;
    }
    patch.config = config;
  }
  if (body.exposure !== undefined || body.exposureDefault !== undefined) {
    patch.config = withExposureConfig(
      patch.config ?? agent.config,
      body.exposure,
      body.exposureDefault,
    );
  }
  assignSelfAdministrationPatch(body, agent, patch);
}

async function assignConfigPatch(
  agent: AgentRecord,
  body: UpdateAgentBody,
  patch: AgentPatch,
  resolveDefaultModel: () => Promise<AgentModelRef>,
): Promise<void> {
  if (body.config === undefined) {
    return;
  }
  assertAllowedAgentConfig(body.config);
  validateConfigPermissions(body.config);
  const config = withPackExplicitness(stripHookConfig(body.config), agent.config);
  if (!graphConfigChanged(agent.config.graphJson, body.config.graphJson)) {
    patch.config = config;
    return;
  }
  assertValidGraphConfig(body.config);
  patch.config = graphNeedsModelSeed(config)
    ? withSeededGraphModels(config, await resolveDefaultModel())
    : config;
}

function graphConfigChanged(previous: unknown, next: unknown): boolean {
  if (next === undefined) {
    return false;
  }
  if (previous === undefined) {
    return true;
  }
  try {
    return JSON.stringify(previous) !== JSON.stringify(next);
  } catch {
    return true;
  }
}

function assignSelfAdministrationPatch(
  body: UpdateAgentBody,
  agent: AgentRecord,
  patch: AgentPatch,
): void {
  if (body.selfAdministrationEnabled === undefined) {
    return;
  }
  patch.config = withSelfAdministrationConfig(
    patch.config ?? agent.config,
    body.selfAdministrationEnabled,
  );
}

async function buildUpdatePatch(
  agents: AgentRegistryPort,
  modePresets: ModePresetRegistryPort,
  profiles: ExecutionProfilePort,
  workspace: AgentWorkspaceRefDeps,
  input: { request: UpdateAgentRequest; agent: AgentRecord },
): Promise<AgentPatch> {
  const { request, agent } = input;
  const body = request.body;
  const patch: AgentPatch = {};
  await assignIdentityPatch({
    agents,
    orgId: request.orgId,
    agentId: request.agentId,
    body,
    patch,
  });
  assignPolicyPatch(body, patch);
  await assignCatalogPatch({
    modePresets,
    orgId: request.orgId,
    localModeIds: [
      ...new Set([...localModeIdsOf(agent.config), ...localModeIdsOf(body.config ?? {})]),
    ],
    body,
    patch,
  });
  if (body.executionProfileId !== undefined) {
    patch.executionProfileId = await validateExecutionProfileId(
      profiles,
      request.orgId,
      body.executionProfileId,
    );
  }
  if (body.defaultWorkspaceRef !== undefined) {
    patch.defaultWorkspaceRef = await validateAgentWorkspaceRef(
      workspace,
      body.defaultWorkspaceRef,
    );
  }
  return patch;
}

async function assignIdentityPatch(input: {
  agents: AgentRegistryPort;
  orgId: string;
  agentId: string;
  body: UpdateAgentBody;
  patch: AgentPatch;
}): Promise<void> {
  const { agents, orgId, agentId, body, patch } = input;
  if (body.name !== undefined) {
    const name = body.name.trim();
    if (!name) {
      throw new AgentValidationException('agent name cannot be empty');
    }
    const existing = await agents.findByName(orgId, name);
    if (existing && existing.id !== agentId) {
      throw new AgentConflictException('agent name taken in org');
    }
    patch.name = name;
  }
  if (body.role !== undefined) {
    patch.role = body.role.trim() || 'Operator';
  }
  if (body.instructions !== undefined) {
    patch.instructions = body.instructions;
  }
}

function assignPolicyPatch(body: UpdateAgentBody, patch: AgentPatch): void {
  if (body.budgetUsdDaily !== undefined) {
    patch.budgetUsdDaily = body.budgetUsdDaily;
  }
  if (body.level !== undefined) {
    patch.level = body.level;
  }
  if (body.parentId !== undefined) {
    patch.parentId = body.parentId;
  }
  if (body.status !== undefined) {
    patch.status = body.status;
  }
}

interface AssignCatalogPatchInput {
  modePresets: ModePresetRegistryPort;
  orgId: string;
  localModeIds: readonly string[];
  body: UpdateAgentBody;
  patch: AgentPatch;
}

async function assignCatalogPatch(input: AssignCatalogPatchInput): Promise<void> {
  const { modePresets, orgId, localModeIds, body, patch } = input;
  if (body.sharedSourceIds !== undefined) {
    patch.sharedSourceIds = body.sharedSourceIds;
  }
  if (body.sourceLevels !== undefined) {
    patch.sourceLevels = body.sourceLevels;
  }
  if (body.secretNames !== undefined) {
    patch.secretNames = body.secretNames;
  }
  if (body.skills !== undefined) {
    patch.skills = body.skills;
  }
  if (body.mcpServers !== undefined) {
    patch.mcpServers = body.mcpServers;
  }
  if (body.enabledPlugins !== undefined) {
    patch.enabledPlugins = body.enabledPlugins;
  }
  if (body.defaultModeId !== undefined) {
    await validateDefaultModeId(modePresets, orgId, body.defaultModeId, localModeIds);
    patch.defaultModeId = body.defaultModeId;
  }
}
