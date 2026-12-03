import { Injectable } from '@harnesys/brix';
import type { ActorRef, AgentPublic, UpdateAgentBody } from '@harnesys/contracts';
import { toActorRef } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import {
  AgentConflictException,
  AgentValidationException,
} from '../../domain/agent/agent.error.ts';
import type { AgentPatch, AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { ModePresetRegistryPort } from '../../domain/mode-presets/mode-preset-registry.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { ActorDirectory } from '../actors/actor-directory.ts';
import { requireDepartment } from '../departments/department.helpers.ts';
import { DepartmentMembershipService } from '../departments/department-membership.service.ts';
import {
  assertAgentWriteAccess,
  requireAgent,
  stripHookConfig,
  toAgentPublic,
  validateDefaultModeId,
  validateDefaultRunDirectory,
  validateExecutionProfileId,
} from './agent.helpers.ts';
import { validateAgentHooks } from './agent-hooks.validation.ts';
import { type AgentWorkspaceRefDeps, validateAgentWorkspaceRef } from './agent-workspace-ref.ts';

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
    private readonly actorDirectory: ActorDirectory,
    private readonly actorPort: ActorDirectoryPort,
    private readonly memberships: DepartmentMembershipService,
    private readonly transactions: OrgTransactionPort,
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
      request,
    );
    await assignHooksPatch(this.agents, request, agent.mcpServers, patch);
    const updated = await this.transactions.runInTransaction(request.orgId, async () => {
      const row = await this.agents.update(request.orgId, request.agentId, patch);
      await this.actorDirectory.afterAgentWrite(request.orgId, request.agentId);
      if (request.body.departmentId !== undefined) {
        await this.applyPrimaryUnit(request, request.body.departmentId);
      }
      return (await this.agents.findById(request.orgId, request.agentId)) ?? row;
    });
    return toAgentPublic(updated, await this.ownerRef(request.orgId, updated));
  }

  private async applyPrimaryUnit(
    request: UpdateAgentRequest,
    departmentId: string | null,
  ): Promise<void> {
    const actor = await this.actorPort.findByRef(request.orgId, 'agent', request.agentId);
    if (actor === null) {
      throw new AgentValidationException(
        `agent actor for ${request.agentId} was not created; retry`,
      );
    }
    await this.memberships.setPrimary({
      orgId: request.orgId,
      actorId: actor.id,
      departmentId,
    });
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
  mcpServers: string[],
  patch: AgentPatch,
): Promise<void> {
  const body = request.body;
  if (body.hooks !== undefined) {
    const result = validateAgentHooks(body.hooks, {
      agentId: request.agentId,
      mcpServers,
      agentIds: (await agents.list(request.orgId)).map((agent) => agent.id),
    });
    if (!result.ok) {
      throw new AgentValidationException('invalid agent hooks', { issues: result.issues });
    }
    patch.hooks = result.hooks;
  }
  if (body.config !== undefined) {
    patch.config = stripHookConfig(body.config);
  }
}

async function buildUpdatePatch(
  agents: AgentRegistryPort,
  modePresets: ModePresetRegistryPort,
  profiles: ExecutionProfilePort,
  workspace: AgentWorkspaceRefDeps,
  request: UpdateAgentRequest,
): Promise<AgentPatch> {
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
  await assignCatalogPatch(modePresets, request.orgId, body, patch);
  if (body.executionProfileId !== undefined) {
    patch.executionProfileId = await validateExecutionProfileId(
      profiles,
      request.orgId,
      body.executionProfileId,
    );
  }
  if (body.defaultRunDirectory !== undefined) {
    patch.defaultRunDirectory = validateDefaultRunDirectory(body.defaultRunDirectory);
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
  if (body.modelId !== undefined) {
    const modelId = body.modelId.trim();
    if (!modelId) {
      throw new AgentValidationException('modelId cannot be empty');
    }
    patch.modelId = modelId;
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

async function assignCatalogPatch(
  modePresets: ModePresetRegistryPort,
  orgId: string,
  body: UpdateAgentBody,
  patch: AgentPatch,
): Promise<void> {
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
    await validateDefaultModeId(modePresets, orgId, body.defaultModeId);
    patch.defaultModeId = body.defaultModeId;
  }
}
