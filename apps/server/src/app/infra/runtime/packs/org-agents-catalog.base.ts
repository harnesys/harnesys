import { ConflictException } from '@harnesys/brix';
import {
  AgentAvatarEmojiSchema,
  AgentAvatarModeSchema,
  normalizeAgentAvatarEmoji,
} from '@harnesys/contracts';
import type {
  AgentCatalogCreated,
  AgentCatalogCreateInput,
  AgentCatalogDefinition,
  AgentCatalogPatch,
  AgentCatalogSummary,
  AgentDefinition,
  AgentsCatalogPort,
  CapabilityScope,
  PackInventoryGroup,
  PackRegistration,
  ToolDefinition,
} from 'harnesys';
import { primaryModelRefOfGraph } from 'harnesys';
import { syncAgentActor } from '../../../application/actors/agent-actor-sync.ts';
import {
  assertUniqueAgentName,
  validateExecutionProfileId,
} from '../../../application/agents/agent.helpers.ts';
import { agentGraphOfConfig } from '../../../application/agents/agent-graph.ts';
import { assertAgentHooks } from '../../../application/agents/agent-hooks.validation.ts';
import { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import type { AgentPatch, AgentRecord } from '../../../domain/agent/agent.ts';
import { agentPackDeclarations } from '../../../domain/agent/agent-pack-config.ts';
import { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import { ExecutionProfilePort } from '../../../domain/execution-profile/execution-profile.port.ts';
import { ModePresetRegistryPort } from '../../../domain/mode-presets/mode-preset-registry.port.ts';
import { OrgTransactionPort } from '../../../domain/persistence/org-transaction.port.ts';
import type { PluginAgentEntry } from '../../../domain/plugin/plugin-runtime.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../../domain/provider/llm-provider.port.ts';
import { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import { toAgentDefinition } from '../agent-definition.mapper.ts';
import type { OrgPluginRuntimeSource } from '../org-plugin-wiring.ts';
import { assignRegistryValidated, buildConfigPatch } from './org-agent-patch.ts';
import { resolveToolsPacks } from './org-agent-tools-packs.ts';
import { listAgentLocalModes } from './org-agents-modes.ts';
import { ownerFieldsOf } from './org-agents-owner.ts';
import { bundleAgents, toPluginSummary } from './org-plugin-agents.ts';
import { packInventoryOf } from './pack-inventory.ts';

export interface OrgAgentsCatalogLocalWrites {
  kind: 'local';
  createAgent: (input: AgentCatalogCreateInput, scope: CapabilityScope) => Promise<AgentRecord>;
  deleteAgent: (orgId: string, agentId: string) => Promise<void>;
  actors: ActorDirectoryPort;
  transactions: OrgTransactionPort;
}

export type OrgAgentsCatalogWrites =
  | OrgAgentsCatalogLocalWrites
  | { kind: 'unavailable'; reason: string };

export interface OrgAgentsCatalogBaseDeps {
  orgId: string;
  agents: AgentRegistryPort;
  threads?: ThreadRepositoryPort;
  providers: LlmProviderPort;
  models: LlmModelPort;
  writes: OrgAgentsCatalogWrites;
  plugins?: OrgPluginRuntimeSource;
  modes?: ModePresetRegistryPort;
  profiles?: ExecutionProfilePort;
  packRegistrations?: () => PackRegistration[];
  baseRegistry?: () => Map<string, ToolDefinition>;
}

export class OrgAgentsCatalogBasePort implements AgentsCatalogPort {
  constructor(protected readonly deps: OrgAgentsCatalogBaseDeps) {}
  async list(
    scope: CapabilityScope,
    filter?: { role?: string; name?: string },
  ): Promise<AgentCatalogSummary[]> {
    const rows = (await this.deps.agents.list(scope.orgId)).filter((row) => {
      if (filter?.role !== undefined && row.role !== filter.role) {
        return false;
      }
      if (filter?.name !== undefined && row.name !== filter.name) {
        return false;
      }
      return true;
    });
    const base = rows.map((row) => {
      const avatarMode = AgentAvatarModeSchema.safeParse(row.config.avatarMode);
      const avatarEmoji = AgentAvatarEmojiSchema.safeParse(
        normalizeAgentAvatarEmoji(row.config.avatarEmoji),
      );
      return {
        id: row.id,
        name: row.name,
        role: row.role,
        instructions: row.instructions,
        parentId: row.parentId,
        ...(typeof row.config.color === 'string' ? { color: row.config.color } : {}),
        ...(avatarMode.success ? { avatarMode: avatarMode.data } : {}),
        ...(avatarEmoji.success ? { avatarEmoji: avatarEmoji.data } : {}),
      };
    });
    const plugin = await this.enabledPluginAgents(scope);
    return [...base, ...plugin.map(toPluginSummary)];
  }

  async listLocalModes(scope: CapabilityScope, agentId: string) {
    return await listAgentLocalModes(
      {
        agents: this.deps.agents,
        ...(this.deps.threads === undefined ? {} : { threads: this.deps.threads }),
        ...(this.deps.modes === undefined ? {} : { presets: this.deps.modes }),
      },
      scope,
      agentId,
    );
  }

  async get(scope: CapabilityScope, id: string): Promise<AgentDefinition | null> {
    const agent = await this.deps.agents.findById(scope.orgId, id);
    if (agent !== undefined) {
      return await definitionOf(agent);
    }
    if (!id.includes(':')) {
      return null;
    }
    const entry = (await this.enabledPluginAgents(scope)).find((row) => row.id === id);
    return entry === undefined ? null : entry.definition;
  }

  async listDefinitions(scope: CapabilityScope): Promise<AgentCatalogDefinition[]> {
    const rows = await this.deps.agents.list(scope.orgId);
    const plugin = await this.enabledPluginAgents(scope);
    return [
      ...(await Promise.all(
        rows.map(async (row) => ({
          id: row.id,
          definition: await definitionOf(row),
        })),
      )),
      ...plugin.map((entry) => ({ id: entry.id, definition: entry.definition })),
    ];
  }

  async create(
    scope: CapabilityScope,
    input: AgentCatalogCreateInput,
  ): Promise<AgentCatalogCreated> {
    const writes = this.requireWrites();
    const created = await this.writeWithActorSync(writes, scope.orgId, async () => {
      const row = await writes.createAgent(input, scope);
      await this.syncActor(writes, row);
      return row;
    });
    const def = await definitionOf(created);
    const primaryModel = primaryModelRefOfGraph(agentGraphOfConfig(created.config));
    return {
      id: created.id,
      name: created.name,
      role: created.role,
      instructions: created.instructions,
      parentId: created.parentId,
      ...(def.tools !== undefined ? { tools: def.tools } : {}),
      ...(primaryModel === undefined ? {} : { model: primaryModel }),
      ...(def.budget ? { budget: def.budget } : {}),
      ...(def.permissions ? { permissions: def.permissions } : {}),
      ...(def.guards && def.guards.length > 0 ? { guards: def.guards } : {}),
      ...(await ownerFieldsOf(writes.actors, scope.orgId, created)),
    };
  }

  async packInventory(scope?: CapabilityScope): Promise<PackInventoryGroup[]> {
    const orgId = scope?.orgId ?? this.deps.orgId;
    const agent =
      scope?.agentId !== undefined
        ? await this.deps.agents.findById(orgId, scope.agentId)
        : undefined;
    const def = agent === undefined ? undefined : await definitionOf(agent);
    return packInventoryOf(this.deps, def);
  }

  async patch(scope: CapabilityScope, id: string, patch: AgentCatalogPatch): Promise<void> {
    const writes = this.requireWrites();
    const agent = await this.deps.agents.findById(scope.orgId, id);
    if (!agent) {
      throw new Error(`agent "${id}" not found`);
    }
    let executionProfileId = patch.executionProfileId;
    if (executionProfileId !== undefined) {
      if (!this.deps.profiles) {
        throw new Error('execution profiles are not available in this host');
      }
      executionProfileId = await validateExecutionProfileId(
        this.deps.profiles,
        this.deps.orgId,
        executionProfileId,
      );
    }
    const next = await this.buildPatch(agent, patch, executionProfileId);
    await this.writeWithActorSync(writes, scope.orgId, async () => {
      const row = await this.deps.agents.update(scope.orgId, id, next);
      const updated = (await this.deps.agents.findById(scope.orgId, id)) ?? row;
      await this.syncActor(writes, updated);
    });
  }

  private async buildPatch(
    agent: AgentRecord,
    patch: AgentCatalogPatch,
    executionProfileId: string | null | undefined,
  ): Promise<AgentPatch> {
    const next: AgentPatch & { config?: Record<string, unknown> } = {};
    await this.assignName(agent, patch, next);
    if (patch.role !== undefined) {
      next.role = patch.role.trim() || 'Operator';
    }
    if (patch.instructions !== undefined) {
      next.instructions = patch.instructions.trim();
    }
    if (patch.model !== undefined) {
      await this.assertModel(patch.model);
    }
    if (patch.parentId !== undefined) {
      next.parentId = patch.parentId;
      next.level = patch.parentId === null ? 'top' : 'delegate';
    }
    if (patch.hooks !== undefined) {
      await this.assignHooks(agent.id, agent.mcpServers, patch.hooks, next);
    }
    if (executionProfileId !== undefined) {
      next.executionProfileId = executionProfileId;
    }
    const config = buildConfigPatch(agent, patch);
    if (config !== undefined && patch.tools !== undefined) {
      Object.assign(config, {
        capabilitiesJson: await resolveToolsPacks(
          patch.tools,
          this.deps,
          agentPackDeclarations(agent.config).packs,
        ),
        capabilitiesExplicit: true,
      });
    }
    if (config !== undefined) {
      next.config = config;
    }
    await assignRegistryValidated(patch, next, this.deps.modes, this.deps.orgId);
    return next;
  }

  private async assignHooks(
    agentId: string,
    mcpServers: string[],
    hooks: unknown[],
    next: AgentPatch,
  ): Promise<void> {
    next.hooks = assertAgentHooks(hooks, {
      agentId,
      mcpServers,
      agentIds: (await this.deps.agents.list(this.deps.orgId)).map((row) => row.id),
    });
  }

  private async assertModel(model: { provider: string; model: string }): Promise<void> {
    const provider = await this.deps.providers.findByName(this.deps.orgId, model.provider);
    if (!provider) {
      throw new Error(`model provider not found: ${model.provider}`);
    }
    const found = await this.deps.models.findByProviderAndName(
      this.deps.orgId,
      provider.id,
      model.model,
    );
    if (!found) {
      throw new Error(`model not found: ${model.provider}/${model.model}`);
    }
  }

  private async assignName(
    agent: AgentRecord,
    patch: AgentCatalogPatch,
    next: AgentPatch,
  ): Promise<void> {
    if (patch.name === undefined) {
      return;
    }
    const name = patch.name.trim();
    if (!name) {
      throw new Error('agent name cannot be empty');
    }
    await assertUniqueAgentName(this.deps.agents, this.deps.orgId, name, agent.id);
    next.name = name;
  }

  async remove(scope: CapabilityScope, id: string): Promise<{ ok: true } | { error: string }> {
    const agent = await this.deps.agents.findById(scope.orgId, id);
    if (!agent) {
      return { error: 'agent not found' };
    }
    if (agent.parentId !== scope.agentId) {
      return { error: 'not your delegate' };
    }
    const writes = this.deps.writes;
    if (writes.kind === 'unavailable') {
      return { error: writes.reason };
    }
    try {
      await writes.deleteAgent(scope.orgId, id);
    } catch (error) {
      if (error instanceof ConflictException) {
        return { error: error.message };
      }
      throw error;
    }
    return { ok: true };
  }
  private requireWrites(): OrgAgentsCatalogLocalWrites {
    const writes = this.deps.writes;
    if (writes.kind === 'unavailable') {
      throw new Error(writes.reason);
    }
    return writes;
  }

  private async syncActor(writes: OrgAgentsCatalogLocalWrites, agent: AgentRecord): Promise<void> {
    await syncAgentActor(writes.actors, agent.orgId, agent);
  }

  private async writeWithActorSync<T>(
    writes: OrgAgentsCatalogLocalWrites,
    orgId: string,
    work: () => Promise<T>,
  ): Promise<T> {
    return await writes.transactions.runInTransaction(orgId, work);
  }

  private async enabledPluginAgents(scope: CapabilityScope): Promise<PluginAgentEntry[]> {
    if (this.deps.plugins === undefined) {
      return [];
    }
    const enabled = (await this.deps.agents.findById(scope.orgId, scope.agentId))?.enabledPlugins;
    if (enabled === undefined || Object.keys(enabled).length === 0) {
      return [];
    }
    const agents = await bundleAgents(this.deps.plugins, scope.orgId);
    return agents.filter((entry) => enabled[entry.plugin] === true);
  }
}
const definitionOf = (agent: AgentRecord): AgentDefinition => toAgentDefinition(agent);
