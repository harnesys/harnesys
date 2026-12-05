import { ENTITY_COLOR_NAMES } from '@harnesys/contracts';
import type { AgentDefinition, AgentModelRef } from '../../domain/agent-definition.ts';
import { primaryModelRefOfGraph } from '../../domain/agent-graph-model.ts';
import { type CapabilityScope, type PackConfig } from '../../domain/pack.ts';
import type {
  AgentCatalogCreateInput,
  AgentCatalogModel,
  AgentCatalogSummary,
  AgentsCatalogPort,
} from '../../ports/agents-catalog.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import {
  loadPackInventory,
  prepareToolCreate,
  subagentPacksFailure,
} from './agent-create-input.ts';
import { permissionsAskGate } from './agent-permissions.ts';
import { AGENT_MODEL_INPUT } from './agents-model-input.ts';
import { BUDGET_TUNING_TEXT, budgetJsonSchema } from './budget-json-schema.ts';
import { HOOKS_CREATE_INPUT, HOOKS_SUBAGENT_CREATE_INPUT } from './hooks-json-schema.ts';
import { createPacksToolsTool } from './packs-tools-tool.ts';
import { runGuard } from './run-guard.ts';
import { scopeFor } from './scope-for.ts';
import { spawnAgentTool } from './spawn-agents-tool.ts';
export interface CreateAgentsToolsParams {
  agents: AgentsCatalogPort;
  resolveScope: () => CapabilityScope;
  ownDelegatesOnly?: boolean;
}
interface AgentsListInput {
  role?: string;
  name?: string;
  verbose?: boolean;
}

export function rowLevel(row: { plugin?: boolean; parentId?: string | null }): string {
  if (row.plugin) {
    return 'plugin';
  }
  return row.parentId ? 'delegate' : 'top';
}

export function catalogModel(model: AgentModelRef): AgentCatalogModel {
  return {
    provider: model.provider,
    model: model.model,
    ...(model.effort ? { effort: model.effort } : {}),
  };
}

export interface AgentListEntryInput {
  deps: { agents: AgentsCatalogPort };
  scope: CapabilityScope;
  row: AgentCatalogSummary;
  parentNames: Map<string, string>;
  withInstructions: boolean;
  prefetched: AgentDefinition | null | undefined;
}

function agentCapabilityFields(def: AgentDefinition | null | undefined): Record<string, unknown> {
  const primaryModel =
    def === null || def === undefined ? undefined : primaryModelRefOfGraph(def.graph);
  const enabledPlugins = Object.keys(def?.enabledPlugins ?? {}).filter(
    (name) => def?.enabledPlugins?.[name],
  );
  const packsDisabled = Object.entries(def?.packDeclarations ?? {})
    .filter(([, value]) => value === false || value === null)
    .map(([name]) => name);
  return {
    packs: Object.keys(def?.packs ?? {}).filter((name) => def?.packs?.[name]),
    packsDisabled,
    ...(def?.tools !== undefined ? { tools: def.tools } : {}),
    ...(def?.skills?.length ? { skills: def.skills } : {}),
    ...(def?.mcpServers?.length ? { mcpServers: def.mcpServers } : {}),
    ...(def?.hooks?.length ? { hooks: def.hooks } : {}),
    ...(def?.disallowedTools?.length ? { disallowedTools: def.disallowedTools } : {}),
    ...(enabledPlugins.length > 0 ? { enabledPlugins } : {}),
    ...(def?.budget !== undefined ? { budget: def.budget } : {}),
    ...(def?.permissions !== undefined ? { permissions: def.permissions } : {}),
    ...(primaryModel ? { model: catalogModel(primaryModel) } : {}),
  };
}

export async function agentListEntry(input: AgentListEntryInput): Promise<Record<string, unknown>> {
  const { deps, scope, row, parentNames, withInstructions, prefetched } = input;
  const def = prefetched !== undefined ? prefetched : await deps.agents.get(scope, row.id);
  return {
    id: row.id,
    name: row.name,
    role: row.role,
    ...(withInstructions ? { instructions: row.instructions } : {}),
    ...agentCapabilityFields(def),
    ...(row.color !== undefined ? { color: row.color } : {}),
    level: rowLevel(row),
    ...(row.parentId ? { parent: parentNames.get(row.parentId) ?? row.parentId } : {}),
  };
}

export function createAgentsTools(deps: CreateAgentsToolsParams): ToolDefinition[] {
  return [
    createPacksToolsTool(deps),
    tool('agents_list', {
      group: 'agents',
      description:
        "List this project's agents: {id, name, role, packs, packsDisabled (owner false/null only), tools (the agent's tool allowlist), skills, mcpServers, disallowedTools, enabledPlugins, hooks?, budget?, permissions, model? (default graph node) {provider, model, effort?}, color?, level top|delegate|plugin, parent?}. instructions are omitted unless verbose: true or a role/name filter (exact match; role is not unique) isolates one agent. permissions are read-only here: patch them via agents_update (requires user approval) or the project UI; hooks too. Call it before agents_create to reuse an existing agent. Spawned children are one-shot with no interactive user: judge fit by packs/model before agents_spawn. packs_tools shows the concrete tools a pack grants before you assign it.",
      input: {
        type: 'object',
        properties: {
          role: { type: 'string', description: 'Filter by role (exact match)' },
          name: { type: 'string', description: 'Filter by name (exact match)' },
          verbose: {
            type: 'boolean',
            description: "Include each agent's full instructions text.",
          },
        },
      },
      execute: async (raw, execCtx) =>
        runGuard(async () => {
          const scope = scopeFor(deps, execCtx);
          const input = (raw ?? {}) as AgentsListInput;
          const filter =
            input.role !== undefined || input.name !== undefined
              ? { role: input.role, name: input.name }
              : undefined;
          const rows = await deps.agents.list(scope, filter);
          const parentNames = new Map(rows.map((row) => [row.id, row.name]));
          const withInstructions =
            input.verbose === true || (filter !== undefined && rows.length === 1);
          const definitions =
            deps.agents.listDefinitions !== undefined
              ? new Map(
                  (await deps.agents.listDefinitions(scope)).map((item) => [
                    item.id,
                    item.definition,
                  ]),
                )
              : undefined;
          return await Promise.all(
            rows.map((row) =>
              agentListEntry({
                deps,
                scope,
                row,
                parentNames,
                withInstructions,
                prefetched:
                  definitions === undefined ? undefined : (definitions.get(row.id) ?? null),
              }),
            ),
          );
        }),
    }),
    tool('agents_create', {
      group: 'agents',
      operations: ['agents'],
      description:
        'Create a standalone top-level agent (sidebar-visible, own threads); for a delegate under you use agents_create_subagent. Host runtime only: placed/fleet runs return an actionable error instead of writing. ' +
        'Load the agent-creator skill first (load_skill) for graphs, packs, budget and HITL, and call agents_list first to reuse an existing agent. ' +
        'Returns the row {id, name, role, instructions, parentId, ownerActorId, owner, ownerWarning, tools, packs, packsConfig, unverifiedTools, model, budget, permissions}. The agent inherits your owner: ownerActorId is the stored accountable owner, owner is that active person or null, and ownerWarning explains a missing or unusable owner — check it and fix ownership with org_agent_owner_set. ' +
        'Omit graph for the host default ReAct graph; an omitted budget is stored as { maxSteps: 50, policy: "ask" }. model {provider, model, effort?} seeds missing graph nodes; omit it for the project default model. skills and mcpServers are sources, not tool names; omitted or [] means none.',
      input: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Display name' },
          role: { type: 'string', description: 'Role label (not unique)' },
          instructions: { type: 'string', description: 'System instructions for the agent' },
          tools: {
            type: 'array',
            items: { type: 'string' },
            description:
              'REQUIRED exact tool names (not pack names) from packs_tools; prefer 2-5 the role actually needs — unused tools cost tokens every step and invite wrong calls. Packs are inferred from these names unless packs is given (ambiguous or unknown names fail with nearest matches) and core is enabled; [] means no pack or host tools (core service tools stay exempt).',
          },
          skills: {
            type: 'array',
            items: { type: 'string' },
            description: 'Skill names to attach',
          },
          mcpServers: {
            type: 'array',
            items: { type: 'string' },
            description: 'MCP server names to attach',
          },
          hooks: HOOKS_CREATE_INPUT,
          budget: budgetJsonSchema({
            policyEnum: ['ask', 'error'],
            description: `Run budget. policy is ask|error; unknown fields are rejected. ${BUDGET_TUNING_TEXT}`,
          }),
          packs: {
            type: 'object',
            description:
              'Optional pack map (name → true | { spec?, disabledTools?, exposure? } | null); omit to infer from tools. When given it is exact: every requested tool must belong to an enabled pack, and disabledTools wins. Example: { files: { disabledTools: ["write_file", "edit_file"] } } for a read-only reviewer; { files: { exposure: { edit_file: "deferred" } } } hides a tool from the system prompt until load_tools reveals it. packsConfig echoes the normalized assignment per pack (an enabled pack without settings is {}); unverifiedTools lists requested host/MCP/core tools that no pack provides. What a spawned child can actually call is defined on agents_spawn.',
          },
          capabilities: {
            type: 'object',
            description: 'Deprecated alias of packs; packs wins when both are present',
          },
          graph: {
            type: 'object',
            description: 'Optional custom graph; omit for host default ReAct',
          },
          color: {
            type: 'string',
            description: `Optional avatar color, one of: ${ENTITY_COLOR_NAMES.join(', ')} (same palette as the user interface swatches).`,
          },
          model: AGENT_MODEL_INPUT,
          permissions: {
            type: 'object',
            description:
              'Permission map op → allow|ask|deny (fs.read, fs.write, process, network, mcp, agents); requires user approval',
            additionalProperties: { type: 'string', enum: ['allow', 'ask', 'deny'] },
          },
        },
        required: ['name', 'role', 'instructions', 'tools'],
      },
      gate: permissionsAskGate,
      execute: async (raw, execCtx) =>
        runGuard(async () => {
          const scope = scopeFor(deps, execCtx);
          const input = raw as AgentCatalogCreateInput & {
            capabilities?: Record<string, PackConfig | null>;
          };
          const inventory = await loadPackInventory(deps.agents);
          if ('error' in inventory) {
            return inventory;
          }
          const prepared = prepareToolCreate({ raw: input, inventory, autoCore: true });
          if ('error' in prepared) {
            return prepared;
          }
          const created = await deps.agents.create(scope, prepared.input);
          return prepared.unverifiedTools.length > 0
            ? { ...created, unverifiedTools: prepared.unverifiedTools }
            : created;
        }),
    }),
    tool('agents_create_subagent', {
      group: 'agents',
      operations: ['agents'],
      description:
        'Create a one-shot delegate under YOU (the calling agent); use agents_create for a standalone project agent visible to the user. Host runtime only: placed/fleet runs return an actionable error instead of writing. ' +
        'Returns the same row shape as agents_create, ownerActorId/owner/ownerWarning included: the delegate inherits your owner — check ownerWarning and fix a missing or unusable owner with org_agent_owner_set. ' +
        'The "agents" pack and its tools are forbidden for delegates. Spawn the delegate with agents_spawn: it runs in the background and its settle report enters this thread as a steering message that wakes a new run — never wait or poll for it. ' +
        'Omit graph for the host default ReAct graph; model {provider, model, effort?} seeds missing graph nodes, omitted uses the project default model.',
      input: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Display name' },
          role: { type: 'string', description: 'Role label (not unique)' },
          instructions: { type: 'string', description: 'System instructions for the subagent' },
          tools: {
            type: 'array',
            items: { type: 'string' },
            description:
              'REQUIRED exact tool names (not pack names) from packs_tools; prefer 2-5 the task actually needs — unused tools cost tokens every step. Packs are inferred from these names by the same rules as agents_create, except core is not auto-added for a delegate; [] means no pack or host tools (core service tools stay exempt).',
          },
          skills: {
            type: 'array',
            items: { type: 'string' },
            description: 'Skill names to attach',
          },
          hooks: HOOKS_SUBAGENT_CREATE_INPUT,
          packs: {
            type: 'object',
            description:
              "Optional pack map with the shape and exactness rules of agents_create.packs, minus the agents pack. It becomes the delegate's exact allowlist of pack tools when spawned; what a child can actually call is defined on agents_spawn.",
          },
          budget: budgetJsonSchema({
            policyEnum: ['error'],
            description: `Run budget; policy is "error" (ask is unavailable in spawn). ${BUDGET_TUNING_TEXT}`,
          }),
          permissions: {
            type: 'object',
            description:
              'Permission map op → allow|ask|deny (fs.read, fs.write, process, network, mcp). Effective rights are intersected with yours; ask acts as deny in spawn.',
          },
          graph: {
            type: 'object',
            description: 'Optional custom graph; omit for host default ReAct',
          },
          model: AGENT_MODEL_INPUT,
          color: {
            type: 'string',
            description: `Optional avatar color, one of: ${ENTITY_COLOR_NAMES.join(', ')} (same palette as the user interface swatches).`,
          },
        },
        required: ['name', 'role', 'instructions', 'tools'],
      },
      execute: async (raw, execCtx) =>
        runGuard(async () => {
          const scope = scopeFor(deps, execCtx);
          const input = raw as AgentCatalogCreateInput & {
            capabilities?: Record<string, PackConfig | null>;
          };
          const packFailure = subagentPacksFailure(input.packs ?? input.capabilities);
          if (packFailure !== null) {
            return packFailure;
          }
          const inventory = await loadPackInventory(deps.agents);
          if ('error' in inventory) {
            return inventory;
          }
          const prepared = prepareToolCreate({
            raw: input,
            inventory,
            autoCore: false,
            forbiddenPack: 'agents',
            parentId: scope.agentId,
          });
          if ('error' in prepared) {
            return prepared;
          }
          const created = await deps.agents.create(scope, prepared.input);
          return prepared.unverifiedTools.length > 0
            ? { ...created, unverifiedTools: prepared.unverifiedTools }
            : created;
        }),
    }),
    spawnAgentTool(deps),
  ];
}
