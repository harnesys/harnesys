import { ForbiddenException, Injectable } from '@harnesys/brix';
import type {
  ActorRef,
  AgentHook,
  AgentPublic,
  CreateAgentBody,
  WorkspaceRef,
} from '@harnesys/contracts';
import { type AgentBudget, canonicalToolNames } from 'harnesys';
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
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { ActorDirectory } from '../actors/actor-directory.ts';
import { syncAgentActor } from '../actors/agent-actor-sync.ts';
import { requireDepartment } from '../departments/department.helpers.ts';
import { DepartmentMembershipService } from '../departments/department-membership.service.ts';
import {
  assertAgentWriteAccess,
  assertNonEmptyName,
  localModeIdsOf,
  requireActiveUserActor,
  stripHookConfig,
  toAgentPublic,
  validateDefaultModeId,
  validateDefaultRunDirectory,
  validateExecutionProfileId,
  withExposureConfig,
  withSelfAdministrationConfig,
} from './agent.helpers.ts';
import { graphNeedsModelSeed, withSeededGraphModels } from './agent-graph.ts';
import { validateAgentHooks } from './agent-hooks.validation.ts';
import { validateAgentWorkspaceRef } from './agent-workspace-ref.ts';
import { resolveOrgDefaultModelRef } from './org-default-model.ts';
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
    private readonly settings: OrgSettingsPort,
    private readonly models: LlmModelPort,
    private readonly providers: LlmProviderPort,
  ) {}

  async execute(request: CreateAgentRequest): Promise<AgentPublic> {
    assertAgentWriteAccess(request.principal, request.orgId);
    const name = assertNonEmptyName(request.body.name);
    if (await this.agents.findByName(request.orgId, name)) {
      throw new AgentConflictException('agent name taken in org');
    }
    if (request.body.departmentId) {
      await requireDepartment(this.departments, request.orgId, request.body.departmentId);
    }
    const defaultModeId = request.body.defaultModeId ?? null;
    await validateDefaultModeId(this.modePresets, request.orgId, defaultModeId, [
      ...localModeIdsOf(request.body.config ?? {}),
    ]);
    const executionProfileId = await validateExecutionProfileId(
      this.profiles,
      request.orgId,
      request.body.executionProfileId ?? null,
    );
    const id = crypto.randomUUID();
    const hooks = await this.validateHooks(request, id);
    const isDelegate = (request.body.level ?? 'top') === 'delegate';
    const baseConfig = withSelfAdministrationConfig(
      withDefaultReactConfig(
        withExposureConfig(
          withToolsConfig(
            withPackExplicitness(stripHookConfig(request.body.config ?? {})),
            request.body.tools,
          ),
          request.body.exposure,
          request.body.exposureDefault,
        ),
        isDelegate,
      ),
      request.body.selfAdministrationEnabled,
    );
    const config = graphNeedsModelSeed(baseConfig)
      ? withSeededGraphModels(
          baseConfig,
          await resolveOrgDefaultModelRef({
            orgId: request.orgId,
            settings: this.settings,
            models: this.models,
            providers: this.providers,
          }),
        )
      : baseConfig;
    const record = buildCreateRecord({
      orgId: request.orgId,
      body: request.body,
      id,
      name,
      config,
      defaultModeId,
      defaultRunDirectory: validateDefaultRunDirectory(request.body.defaultRunDirectory ?? null),
      defaultWorkspaceRef: await this.workspaceRefOf(request),
      executionProfileId,
      hooks,
      ownerActorId: await this.resolveOwnerActorId(request),
    });
    const created = await this.transactions.runInTransaction(request.orgId, async () => {
      const inserted = await this.agents.insert(record);
      const synced = await syncAgentActor(this.actorPort, request.orgId, inserted);
      if (request.body.departmentId) {
        await this.memberships.add({
          orgId: request.orgId,
          departmentId: request.body.departmentId,
          actorId: synced.actor.id,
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
      if (request.ownerActorId === null) {
        return null;
      }
      await requireActiveUserActor(this.actorPort, request.orgId, request.ownerActorId);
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
  config: Record<string, unknown>;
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
    config: input.config,
    hooks: input.hooks,
    createdAt: now,
    updatedAt: now,
  };
}

const PACK_CONFIG_KEYS = ['capabilitiesJson', 'packs', 'capabilities'] as const;

function packConfigValue(config: Record<string, unknown>): unknown {
  for (const key of PACK_CONFIG_KEYS) {
    const value = config[key];
    if (value !== undefined && value !== null) {
      return value;
    }
  }
  return undefined;
}

function samePackConfig(left: unknown, right: unknown): boolean {
  if (left === right) {
    return true;
  }
  if (typeof left !== 'object' || typeof right !== 'object' || left === null || right === null) {
    return false;
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
      return false;
    }
    return left.every((item, index) => samePackConfig(item, right[index]));
  }
  const leftEntries = Object.entries(left);
  const rightEntries = Object.entries(right);
  if (leftEntries.length !== rightEntries.length) {
    return false;
  }
  return leftEntries.every(([key, value]) =>
    samePackConfig(value, (right as Record<string, unknown>)[key]),
  );
}

export function withPackExplicitness(
  config: Record<string, unknown>,
  existingConfig?: Record<string, unknown>,
): Record<string, unknown> {
  const packs = packConfigValue(config);
  const preserve = existingConfig?.capabilitiesExplicit === true;
  if (packs === undefined) {
    return preserve ? { ...config, capabilitiesExplicit: true } : config;
  }
  const unchanged =
    existingConfig !== undefined && samePackConfig(packs, packConfigValue(existingConfig));
  if (unchanged) {
    return preserve ? { ...config, capabilitiesExplicit: true } : config;
  }
  return { ...config, capabilitiesExplicit: true };
}

function withToolsConfig(
  config: Record<string, unknown>,
  tools: string[] | undefined,
): Record<string, unknown> {
  if (tools === undefined) {
    return config;
  }
  const parsed = canonicalToolNames(tools);
  if ('error' in parsed) {
    throw new AgentValidationException(`tools ${parsed.error}`);
  }
  return { ...config, toolsJson: parsed.tools };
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
