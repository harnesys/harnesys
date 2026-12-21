import { AGENT_AVATAR_EMOJIS, AGENT_AVATAR_MODES, ENTITY_COLOR_NAMES } from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { AgentCatalogCreateInput, AgentsCatalogPort } from '../../ports/agents-catalog.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { loadPackInventory, prepareToolCreate } from './agent-create-input.ts';
import { permissionsAskGate } from './agent-permissions.ts';
import { agentsListTool } from './agents-list-tool.ts';
import { AGENT_MODEL_INPUT } from './agents-model-input.ts';
import { BUDGET_TUNING_TEXT, budgetJsonSchema } from './budget-json-schema.ts';
import { HOOKS_CREATE_INPUT, HOOKS_SUBAGENT_CREATE_INPUT } from './hooks-json-schema.ts';
import { runGuard } from './run-guard.ts';
import { scopeFor } from './scope-for.ts';
import { spawnAgentTool } from './spawn-agents-tool.ts';
import { createToolsCatalogTool } from './tools-catalog-tool.ts';

export {
  type AgentListEntryInput,
  agentListEntry,
  catalogModel,
  rowLevel,
} from './agents-list-tool.ts';
export interface CreateAgentsToolsParams {
  agents: AgentsCatalogPort;
  resolveScope: () => CapabilityScope;
  ownDelegatesOnly?: boolean;
}

export function createAgentsTools(deps: CreateAgentsToolsParams): ToolDefinition[] {
  return [
    createToolsCatalogTool(deps),
    agentsListTool(deps),
    tool('agents_create', {
      group: 'agents',
      operations: ['agents'],
      description:
        'Create a standalone top-level agent (sidebar-visible, own threads); for a delegate under you use agents_create_subagent. Host runtime only: placed/fleet runs return an actionable error instead of writing. ' +
        'Load the agent-creator skill first (load_skill) for graphs, budget and HITL, and call agents_list first to reuse an existing agent. ' +
        "Returns the row {id, name, role, instructions, parentId, ownerActorId, owner, ownerWarning, tools, unverifiedTools, model, budget, permissions}. unverifiedTools echoes requested tools the host provides outside this project's wired sources (host/MCP/core service tools). The agent inherits your owner: ownerActorId is the stored accountable owner, owner is that active person or null, and ownerWarning explains a missing or unusable owner — check it and fix ownership with org_agent_owner_set. " +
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
              'REQUIRED exact tool names from tools_catalog; prefer 2-5 the role actually needs — unused tools cost tokens every step and invite wrong calls. The host resolves every name to what grants it (unknown names fail with the nearest matches) and enables core for a top-level agent; [] means no project tools (core service tools stay exempt).',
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
          graph: {
            type: 'object',
            description: 'Optional custom graph; omit for host default ReAct',
          },
          color: {
            type: 'string',
            description: `Optional avatar color, one of: ${ENTITY_COLOR_NAMES.join(', ')} (same palette as the user interface swatches).`,
          },
          avatarMode: {
            type: 'string',
            enum: [...AGENT_AVATAR_MODES],
            description:
              'Optional avatar style: image (uploaded picture), emoji (built-in live emoji mascot that reacts to agent state), or initials. Defaults to initials without an uploaded image.',
          },
          avatarEmoji: {
            type: 'string',
            enum: [...AGENT_AVATAR_EMOJIS],
            description: `Optional live emoji mascot: ${AGENT_AVATAR_EMOJIS.join(', ')}.`,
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
          const input = raw as AgentCatalogCreateInput;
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
        'Subagents cannot use the agents pack/group at all (nesting ban): agents_*, modes_*, mode_presets_*, tools_catalog and agent_change_* are unavailable to delegates. Spawn the delegate with agents_spawn: it runs in the background and its settle report enters this thread as a steering message that wakes a new run — never wait or poll for it. ' +
        'modeId copies an agent-local mode from you or an org mode preset into the delegate and sets it as the default mode; mode instructions, skills, permissions, packs and exposure then apply on every run. ' +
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
              'REQUIRED exact tool names from tools_catalog; prefer 2-5 the task actually needs — unused tools cost tokens every step. Names are resolved by the same rules as agents_create, except core is not auto-added for a delegate; [] means no project tools (core service tools stay exempt).',
          },
          skills: {
            type: 'array',
            items: { type: 'string' },
            description: 'Skill names to attach',
          },
          hooks: HOOKS_SUBAGENT_CREATE_INPUT,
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
          modeId: {
            type: 'string',
            description:
              'Agent-local mode id from your own config.modesJson, or an org mode preset id; the delegate gets a copy and its defaultModeId is set. Unknown ids fail.',
          },
          color: {
            type: 'string',
            description: `Optional avatar color, one of: ${ENTITY_COLOR_NAMES.join(', ')} (same palette as the user interface swatches).`,
          },
          avatarMode: {
            type: 'string',
            enum: [...AGENT_AVATAR_MODES],
            description:
              'Optional avatar style: image (uploaded picture), emoji (built-in live emoji mascot that reacts to agent state), or initials. Defaults to initials without an uploaded image.',
          },
          avatarEmoji: {
            type: 'string',
            enum: [...AGENT_AVATAR_EMOJIS],
            description: `Optional live emoji mascot: ${AGENT_AVATAR_EMOJIS.join(', ')}.`,
          },
        },
        required: ['name', 'role', 'instructions', 'tools'],
      },
      execute: async (raw, execCtx) =>
        runGuard(async () => {
          const scope = scopeFor(deps, execCtx);
          const input = raw as AgentCatalogCreateInput;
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
