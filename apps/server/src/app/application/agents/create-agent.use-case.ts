import { ForbiddenException, Injectable } from '@harnesys/brix';
import type {
  ActorRef,
  AgentHook,
  AgentPublic,
  CreateAgentBody,
  WorkspaceRef,
} from '@harnesys/contracts';
import type { AgentBudget } from 'harnesys';
import { toActorRef } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import {
  AgentConflictException,
  AgentValidationException,
} from '../../domain/agent/agent.error.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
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
  assertNonEmptyName,
  stripHookConfig,
  toAgentPublic,
  validateDefaultModeId,
  validateDefaultRunDirectory,
  validateExecutionProfileId,
} from './agent.helpers.ts';
import { validateAgentHooks } from './agent-hooks.validation.ts';
import { validateAgentWorkspaceRef } from './agent-workspace-ref.ts';
import { buildReactGraph, resolveReactBudget } from './react-preset.ts';

export interface CreateAgentRequest {
  orgId: string;
  body: CreateAgentBody;
  principal?: Principal | null;
  ownerActorId?: string | null;
}

@Injectable()
export class CreateAgentUseCase {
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

  async execute(request: CreateAgentRequest): Promise<AgentPublic> {
    assertAgentWriteAccess(request.principal, request.orgId);
    const name = assertNonEmptyName(request.body.name);
    if (await this.agents.findByName(request.orgId, name)) {
      throw new AgentConflictException('agent name taken in org');
    }
    const modelId = request.body.modelId.trim();
    if (!modelId) {
      throw new AgentValidationException('modelId is required');
    }
    if (request.body.departmentId) {
      await requireDepartment(this.departments, request.orgId, request.body.departmentId);
    }
    const defaultModeId = request.body.defaultModeId ?? null;
    await validateDefaultModeId(this.modePresets, request.orgId, defaultModeId);
    const executionProfileId = await validateExecutionProfileId(
      this.profiles,
      request.orgId,
      request.body.executionProfileId ?? null,
    );
    const id = crypto.randomUUID();
    const hooks = await this.validateHooks(request, id);
    const record = buildCreateRecord({
      orgId: request.orgId,
      body: request.body,
      id,
      name,
      modelId,
      defaultModeId,
      defaultRunDirectory: validateDefaultRunDirectory(request.body.defaultRunDirectory ?? null),
      defaultWorkspaceRef: await this.workspaceRefOf(request),
      executionProfileId,
      hooks,
      ownerActorId: await this.resolveOwnerActorId(request),
    });
    const created = await this.transactions.runInTransaction(request.orgId, async () => {
      const inserted = await this.agents.insert(record);
      await this.actorDirectory.afterAgentWrite(request.orgId, inserted.id);
      if (request.body.departmentId) {
        const actor = await this.actorPort.findByRef(request.orgId, 'agent', inserted.id);
        if (actor === null) {
          throw new AgentValidationException(
            `agent actor for ${inserted.id} was not created; retry`,
          );
        }
        await this.memberships.add({
          orgId: request.orgId,
          departmentId: request.body.departmentId,
          actorId: actor.id,
          role: 'member',
          isPrimary: true,
        });
      }
      return (await this.agents.findById(request.orgId, inserted.id)) ?? inserted;
    });
    return toAgentPublic(created, await this.ownerRef(request.orgId, created));
  }

  private async resolveOwnerActorId(request: CreateAgentRequest): Promise<string | null> {
    if (request.ownerActorId !== undefined) {
      return request.ownerActorId;
    }
    if (request.principal?.kind !== 'user') {
      return null;
    }
    const actor = await this.actorDirectory.ensureUserActor(
      request.orgId,
      request.principal.userId,
    );
    if (actor === null) {
      throw new ForbiddenException('An active membership is required to own a new agent');
    }
    return actor.id;
  }

  private async ownerRef(orgId: string, record: AgentRecord): Promise<ActorRef | null> {
    const ownerActorId = record.ownerActorId ?? null;
    if (ownerActorId === null) {
      return null;
    }
    const actor = await this.actorPort.findById(orgId, ownerActorId);
    return actor === null ? null : toActorRef(actor);
  }

  private async workspaceRefOf(request: CreateAgentRequest): Promise<WorkspaceRef | null> {
    const body = request.body;
    if (body.defaultWorkspaceRef !== undefined && body.defaultRunDirectory !== undefined) {
      throw new AgentValidationException(
        'defaultRunDirectory and defaultWorkspaceRef are mutually exclusive',
      );
    }
    return await validateAgentWorkspaceRef(
      {
        orgId: request.orgId,
        sources: this.sources,
        layout: this.layout,
        localHostId: this.machineConfig.get().id,
      },
      body.defaultWorkspaceRef ?? null,
    );
  }

  private async validateHooks(request: CreateAgentRequest, agentId: string): Promise<AgentHook[]> {
    if (request.body.hooks === undefined) {
      return [];
    }
    const result = validateAgentHooks(request.body.hooks, {
      agentId,
      mcpServers: request.body.mcpServers ?? [],
      agentIds: (await this.agents.list(request.orgId)).map((agent) => agent.id),
    });
    if (!result.ok) {
      throw new AgentValidationException('invalid agent hooks', { issues: result.issues });
    }
    return result.hooks;
  }
}

interface BuildCreateRecordInput {
  orgId: string;
  body: CreateAgentBody;
  id: string;
  name: string;
  modelId: string;
  defaultModeId: string | null;
  defaultRunDirectory: string | null;
  defaultWorkspaceRef: WorkspaceRef | null;
  executionProfileId: string | null;
  hooks: AgentHook[];
  ownerActorId: string | null;
}

function buildCreateRecord(input: BuildCreateRecordInput): AgentRecord {
  const now = new Date().toISOString();
  const { body } = input;
  return {
    id: input.id,
    orgId: input.orgId,
    name: input.name,
    role: body.role.trim() || 'Operator',
    instructions: body.instructions ?? '',
    modelId: input.modelId,
    budgetUsdDaily: body.budgetUsdDaily ?? null,
    level: body.level ?? 'top',
    parentId: body.parentId ?? null,
    departmentId: null,
    ownerActorId: input.ownerActorId,
    executionProfileId: input.executionProfileId,
    status: body.status ?? 'active',
    sharedSourceIds: body.sharedSourceIds ?? [],
    sourceLevels: body.sourceLevels ?? {},
    secretNames: body.secretNames ?? [],
    skills: body.skills ?? [],
    mcpServers: body.mcpServers ?? [],
    enabledPlugins: body.enabledPlugins ?? {},
    defaultModeId: input.defaultModeId,
    defaultRunDirectory: input.defaultRunDirectory,
    defaultWorkspaceRef: input.defaultWorkspaceRef,
    config: withDefaultReactConfig(
      stripHookConfig(body.config ?? {}),
      (body.level ?? 'top') === 'delegate',
    ),
    hooks: input.hooks,
    createdAt: now,
    updatedAt: now,
  };
}

function withDefaultReactConfig(
  config: Record<string, unknown>,
  isDelegate: boolean,
): Record<string, unknown> {
  const provided = config.budgetJson as AgentBudget | undefined;
  if (config.graphJson !== undefined) {
    return isDelegate && provided?.policy === 'ask'
      ? { ...config, budgetJson: resolveReactBudget(true, provided) }
      : config;
  }
  return {
    ...config,
    graphJson: buildReactGraph(),
    budgetJson: resolveReactBudget(isDelegate, provided),
  };
}
