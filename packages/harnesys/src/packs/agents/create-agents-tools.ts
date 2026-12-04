import { ENTITY_COLOR_NAMES } from '@harnesys/contracts';
import type { AgentDefinition, AgentModelRef } from '../../domain/agent-definition.ts';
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
async function withInheritedModel(
  agents: AgentsCatalogPort,
  scope: CapabilityScope,
  input: AgentCatalogCreateInput,
): Promise<AgentCatalogCreateInput> {
  if (input.model !== undefined) {
    return input;
  }
  const creator = await agents.get(scope, scope.agentId);
  return creator?.model ? { ...input, model: creator.model } : input;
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
    ...(def?.model ? { model: catalogModel(def.model) } : {}),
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
        "List agents in this project: id, name, role, packs, packsDisabled (owner false/null only), tools (the agent tool allowlist), skills, mcpServers, disallowedTools, enabledPlugins, budget, permissions, model {provider, model, effort?}, color, level top|delegate|plugin, parent?. instructions are omitted by default; they are returned in full when a role/name filter isolates a single agent or with verbose: true. Optional role/name filters (exact match); role is not unique. packs/skills/mcpServers list enabled sources per agent; tools is the exact allowlist that further narrows them — a spawned child can call exactly its own enabled packs (with their disabledTools/exposure trims applied) and, through its own mcpServers, parent-side MCP tools; it never inherits the spawner's pack tools. Core service tools (load_tools/load_skill/Skill) are added when the child's core pack is on. Spawns from a thread's main run additionally carry host run-context tools (e.g. threads_history) that no pack manages; placed/fleet-run spawns never inherit those, and there load_tools is always available, even without core. permissions are shown read-only here; patch them via agents_update (requires user approval) or the project UI. hooks are returned when present (patch via agents_update). Prefer reuse via agents_list before agents_create. Spawned children are one-shot with no interactive user: judge fit by packs/model before agents_spawn. Call packs_tools to see the concrete tools a pack would grant before assigning it.",
      input: {
        type: 'object',
        properties: {
          role: { type: 'string', description: 'Filter by role (exact match)' },
          name: { type: 'string', description: 'Filter by name (exact match)' },
          verbose: {
            type: 'boolean',
            description:
              "Include each agent's full instructions text. Default false omits instructions.",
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
        'Create a standalone top-level agent in this project (visible to the user in the sidebar, own threads). For a delegate under you use agents_create_subagent. Host runtime only: placed/fleet runs return an actionable error instead of writing. ' +
        'Returns the full row: { id, name, role, instructions, parentId, ownerActorId, owner?, ownerWarning, tools, packs, packsConfig?, unverifiedTools?, model? {provider, model, effort?}, budget?, permissions? }. The new agent inherits the creating agent owner: ownerActorId is the stored accountable owner, owner is that active person or null, and ownerWarning explains a missing or unusable owner — check it and fix ownership with org_agent_owner_set. ' +
        'tools is REQUIRED and takes exact tool names, not pack names: call packs_tools first, pass the tools the role actually needs, and prefer 2-5 — unused tools cost tokens every step and invite wrong calls. ' +
        'When packs is omitted the host infers packs from tools (a tool may map to one pack; ambiguity and unknown names fail with nearest matches) and enables core for this top-level agent. ' +
        'Passing packs explicitly uses exactly that map: every requested tool must belong to an enabled pack, and disabledTools wins. ' +
        'Trim with packs: { files: { disabledTools: ["write_file", "edit_file"] } } for a read-only reviewer. tools: [] means no pack or host tools (core service tools stay exempt). ' +
        'packsConfig echoes the normalized assignment per pack — an enabled pack without settings is {}; settings and trims appear as { spec?, disabledTools?, exposure? }. unverifiedTools lists requested host/MCP/core tools that no pack provides. ' +
        'Before creating, load_skill("agent-creator") for graphs, packs, budget, and HITL. Omit graph to let the host build a default ReAct graph; when budget is omitted the host stores { maxSteps: 50, policy: "ask" }. budget.policy is ask|error; budget also accepts the tuning fields warnAtSteps, closeOnExhaustion, extendDefaultPct and rejects anything else. ' +
        'skills/mcpServers/enabledPlugins: sources, not tool names; omitted or [] means none. Passing permissions requires user approval. Call agents_list first to reuse an existing agent when possible.',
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
              'REQUIRED exact tool names (not pack names). Call packs_tools first; prefer 2-5 tools the role actually needs — unused tools cost tokens every step. Packs are inferred from these names unless packs is given; [] means no pack or host tools (core service tools stay exempt).',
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
            description:
              'Run budget. Default ReAct is cyclic: omit graph+budget and the host stores { maxSteps: 50, policy: "ask" }. policy is ask|error. ' +
              BUDGET_TUNING_TEXT,
          }),
          packs: {
            type: 'object',
            description:
              "Optional pack map (name → true | { spec?, disabledTools?, exposure? } | null); omit to infer packs from tools. Use { disabledTools: [...] } to drop individual tools a pack carries and { exposure: { tool: \"deferred\" } } to hide tools from the system prompt until load_tools reveals them; check contents with packs_tools. When given, this is exact: every requested tool must belong to an enabled pack, a tool from a disabled/omitted pack fails, and disabledTools wins. For spawned (delegated) runs this map is the exact allowlist of pack tools — the child never inherits the spawner's pack tools. Outside the map: spawns from a thread's main run get core service tools (load_tools/load_skill/Skill) when the core pack is on, plus host run-context tools (e.g. threads_history) that no pack manages; placed/fleet-run spawns get no host run-context tools — there load_tools is always added and load_skill/Skill only when the core pack is on — and each spawn may only call parent-side MCP tools whose server is in the child's own mcpServers.",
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
          model: {
            type: 'object',
            description: 'Optional model ref (provider, model, effort, generation)',
          },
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
          const created = await deps.agents.create(
            scope,
            await withInheritedModel(deps.agents, scope, prepared.input),
          );
          return prepared.unverifiedTools.length > 0
            ? { ...created, unverifiedTools: prepared.unverifiedTools }
            : created;
        }),
    }),
    tool('agents_create_subagent', {
      group: 'agents',
      operations: ['agents'],
      description:
        'Create a subagent delegate under YOU (the calling agent). Host runtime only: placed/fleet runs return an actionable error instead of writing. ' +
        'Returns the full row: { id, name, role, instructions, parentId, ownerActorId, owner?, ownerWarning, tools, packs, packsConfig?, unverifiedTools?, model? {provider, model, effort?}, budget?, permissions? }; packsConfig echoes the normalized assignment per pack — an enabled pack without settings is {}; settings and trims appear as { spec?, disabledTools?, exposure? }. ' +
        'The delegate inherits your owner: ownerActorId is the stored accountable owner, owner is that active person or null, and ownerWarning explains a missing or unusable owner — check it and fix ownership with org_agent_owner_set. ' +
        'tools is REQUIRED and takes exact tool names, not pack names: call packs_tools first, pass the tools the task actually needs, and prefer 2-5 — unused tools cost tokens every step and invite wrong calls. ' +
        'When packs is omitted the host infers packs from tools (a tool may map to one pack; ambiguity and unknown names fail with nearest matches); core is not auto-added for a delegate. ' +
        'Passing packs explicitly uses exactly that map: every requested tool must belong to an enabled pack, and disabledTools wins. tools: [] means no pack or host tools (core service tools stay exempt). ' +
        'Trim with packs: { files: { disabledTools: ["delete_file"] } } — disabledTools wins over a requested tool. ' +
        'The "agents" pack and its tools are forbidden for delegates. Spawn them with agents_spawn: ' +
        'a spawned delegate runs in the background and its settle report enters this thread as a steering ' +
        'message that wakes a new run — never wait or poll for it. ' +
        'Use agents_create instead for a standalone project agent visible to the user.',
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
              'REQUIRED exact tool names (not pack names). Call packs_tools first; prefer 2-5 tools the task actually needs — unused tools cost tokens every step. Packs are inferred from these names unless packs is given; [] means no pack or host tools (core service tools stay exempt).',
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
              'Optional pack map (name → true | { spec?, disabledTools?, exposure? } | null); omit to infer packs from tools; "agents" is rejected. disabledTools drops individual tools a pack would grant; exposure "deferred" hides a tool until load_tools. When given this map must cover every requested tool and disabledTools wins. This map is the exact allowlist of pack tools for the delegate: when spawned it can call only its enabled packs (trims applied) and parent-side MCP tools whose server is in its own mcpServers. Core service tools (load_tools/load_skill/Skill) come with the core pack; host run-context tools (e.g. threads_history) attach only to spawns from a thread\'s main run — placed/fleet-run spawns never inherit them, and there load_tools is available even without core. See packs_tools.',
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
          const created = await deps.agents.create(
            scope,
            await withInheritedModel(deps.agents, scope, prepared.input),
          );
          return prepared.unverifiedTools.length > 0
            ? { ...created, unverifiedTools: prepared.unverifiedTools }
            : created;
        }),
    }),
    spawnAgentTool(deps),
  ];
}
