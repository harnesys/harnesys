import { AGENT_AVATAR_EMOJIS, AGENT_AVATAR_MODES, ENTITY_COLOR_NAMES } from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { AgentCatalogCreateInput, AgentsCatalogPort } from '../../ports/agents-catalog.ts';
import { type ToolContext, type ToolDefinition, tool } from '../../ports/tools.ts';
import {
  loadPackInventory,
  type PreparedToolCreate,
  prepareToolCreate,
} from './agent-create-input.ts';
import { agentCreatePermissionsGate } from './agent-permissions.ts';
import { agentsListTool } from './agents-list-tool.ts';
import { AGENT_MODEL_INPUT } from './agents-model-input.ts';
import { BUDGET_TUNING_TEXT, budgetJsonSchema } from './budget-json-schema.ts';
import { delegateAgentsTool } from './delegate-agents-tool.ts';
import { HOOKS_CREATE_INPUT, MAX_STOP_ATTEMPTS_INPUT } from './hooks-json-schema.ts';
import { runGuard } from './run-guard.ts';
import { scopeFor } from './scope-for.ts';
import { TOOL_GUARD_RULES_SCHEMA } from './tool-guard-schema.ts';
import { createToolsCatalogTool } from './tools-catalog-tool.ts';

export {
  type AgentListEntryInput,
  agentListEntry,
  catalogModel,
  rowLevel,
} from './agents-list-tool.ts';

export const CREATE_AGENT_ACTIONS = ['agent', 'subagent'] as const;
export type CreateAgentAction = (typeof CREATE_AGENT_ACTIONS)[number];

function hasCreateAction(value: unknown): value is CreateAgentAction {
  return typeof value === 'string' && (CREATE_AGENT_ACTIONS as readonly unknown[]).includes(value);
}

function invalidCreateActionError(action: unknown): string {
  const shown = JSON.stringify(action) ?? String(action);
  return `unknown action: ${shown}; valid actions: ${CREATE_AGENT_ACTIONS.join(', ')}. Use action "agent" for a standalone top-level project agent, or action "subagent" for a one-shot delegate under you.`;
}

function actionSpecificInputError(
  action: CreateAgentAction,
  input: AgentCatalogCreateInput,
): string | null {
  if (action === 'agent' && input.modeId !== undefined) {
    return '"modeId" is not accepted for action "agent"; it applies only to action "subagent" (agents manage their default mode through agent_change_set). Omit modeId or use action "subagent".';
  }
  if (action === 'subagent' && input.mcpServers !== undefined) {
    return '"mcpServers" is not accepted for action "subagent"; subagents inherit MCP grants from you and the tools you list. Omit mcpServers or use action "agent".';
  }
  if (action === 'subagent' && input.budget?.policy === 'ask') {
    return 'budget.policy "ask" is unavailable for action "subagent" (delegates have no interactive user); use "error" or omit policy.';
  }
  return null;
}

function prepareForAction(
  action: CreateAgentAction,
  input: AgentCatalogCreateInput,
  inventory: Awaited<ReturnType<typeof loadPackInventory>>,
  scope: CapabilityScope,
): PreparedToolCreate | { error: string } {
  if ('error' in inventory) {
    return inventory;
  }
  if (action === 'agent') {
    return prepareToolCreate({ raw: input, inventory, autoCore: true });
  }
  return prepareToolCreate({
    raw: input,
    inventory,
    autoCore: false,
    forbiddenPack: 'agents',
    parentId: scope.agentId,
  });
}

export interface CreateAgentsToolsParams {
  agents: AgentsCatalogPort;
  resolveScope: () => CapabilityScope;
  ownDelegatesOnly?: boolean;
}

async function executeCreate(
  deps: CreateAgentsToolsParams,
  raw: unknown,
  execCtx: ToolContext,
): Promise<unknown> {
  const scope = scopeFor(deps, execCtx);
  const rawInput = (raw ?? {}) as AgentCatalogCreateInput & { action?: unknown };
  const { action, ...input } = rawInput;
  if (!hasCreateAction(action)) {
    return { error: invalidCreateActionError(action) };
  }
  const invalid = actionSpecificInputError(action, input);
  if (invalid !== null) {
    return { error: invalid };
  }
  const inventory = await loadPackInventory(deps.agents);
  if ('error' in inventory) {
    return inventory;
  }
  const prepared = prepareForAction(action, input, inventory, scope);
  if ('error' in prepared) {
    return prepared;
  }
  const created = await deps.agents.create(scope, prepared.input);
  return prepared.unverifiedTools.length > 0
    ? { ...created, unverifiedTools: prepared.unverifiedTools }
    : created;
}

export function createAgentsTools(deps: CreateAgentsToolsParams): ToolDefinition[] {
  return [
    createToolsCatalogTool(deps),
    agentsListTool(deps),
    tool('agents_create', {
      group: 'agents',
      operations: ['agents'],
      description:
        'Create an agent by action. action "agent": standalone top-level agent (sidebar-visible, own threads); action "subagent": one-shot delegate under YOU for agents_spawn. Host runtime only: placed/fleet runs return an actionable error instead of writing. ' +
        'Load the agent-creator skill first (load_skill) for graphs, budget and HITL, and call agents_list first to reuse an existing agent. ' +
        'Returns the row {id, name, role, instructions, parentId, ownerActorId, owner, ownerWarning, tools, unverifiedTools, model, budget, permissions, guards?}. unverifiedTools echoes requested host/MCP tools this project does not wire; core service tools are auto-granted and never listed there. The agent inherits your owner: ownerActorId is the stored accountable owner, owner is that active person or null, and ownerWarning explains a missing or unusable owner — check it and fix ownership with org_agent_owner_set. ' +
        'Omit graph for the host default ReAct graph; an omitted budget is stored as { maxSteps: 50, policy: "ask" } for action "agent" (a delegate has no user, so action "subagent" forces policy "error"). model {provider, model, effort?} seeds missing graph nodes; omit it for the project default model. ' +
        'action "subagent" modeId copies an agent-local mode from you or an org mode preset into the delegate and sets it as the default mode; mode instructions, skills, permissions, packs and exposure then apply on every run. ' +
        'Subagents cannot use the agents pack/group at all (nesting ban): agents_*, modes, modes_list, mode_presets, tools_catalog and agent_change_* are unavailable to delegates, and core is not auto-added. Subagent permissions are pre-approved here, intersected with yours, and ask acts as deny in spawn. ' +
        'skills and mcpServers are sources, not tool names; omitted or [] means none; mcpServers is accepted for action "agent" only. Use agents_spawn to run a delegate: it runs in the background and its settle report enters this thread as a steering message that wakes a new run — never wait or poll for it.',
      input: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...CREATE_AGENT_ACTIONS],
            description:
              'agent creates a standalone top-level project agent (sidebar-visible, own threads, core auto-added); subagent creates a one-shot spawn-only delegate under you (core not auto-added, nesting ban).',
          },
          name: { type: 'string', description: 'Display name' },
          role: { type: 'string', description: 'Role label (not unique)' },
          instructions: {
            type: 'string',
            description: 'System instructions for the agent or subagent',
          },
          tools: {
            type: 'array',
            items: { type: 'string' },
            description:
              'REQUIRED exact tool names from tools_catalog; prefer 2-5 the role actually needs — unused tools cost tokens every step and invite wrong calls. The host resolves every name to what grants it (unknown names fail with the nearest matches); action "agent" also enables core, action "subagent" does not auto-add core; [] means no project tools (core service tools stay exempt).',
          },
          skills: {
            type: 'array',
            items: { type: 'string' },
            description: 'Skill names to attach',
          },
          mcpServers: {
            type: 'array',
            items: { type: 'string' },
            description: 'MCP server names to attach (action "agent" only)',
          },
          hooks: HOOKS_CREATE_INPUT,
          maxStopAttempts: MAX_STOP_ATTEMPTS_INPUT,
          budget: budgetJsonSchema({
            policyEnum: ['ask', 'error'],
            description: `Run budget. policy is ask|error for action "agent"; action "subagent" accepts only "error" (ask is unavailable in spawn); unknown fields are rejected. ${BUDGET_TUNING_TEXT}`,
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
              'Permission map keyed by tool:<toolName> or tool:<toolName>:<action> → allow|ask|deny. For action "agent" setting permissions requires user approval; for action "subagent" effective rights are intersected with yours and ask acts as deny in spawn.',
            propertyNames: { pattern: '^tool:[^:]+(?::.+)?$' },
            additionalProperties: { type: 'string', enum: ['allow', 'ask', 'deny'] },
          },
          guards: {
            ...TOOL_GUARD_RULES_SCHEMA,
            description:
              'Optional tool guard rules applied to this agent before tool gates and permissions (max 100). Each rule: { id?, tool (name or glob), path? (glob relative to the agent cwd), decision: allow|deny, reason? }. First match wins; allow only lifts guard denials and never bypasses permissions; deny blocks the call with a message naming the rule.',
          },
          modeId: {
            type: 'string',
            description:
              'action "subagent" only: agent-local mode id from your own config.modesJson, or an org mode preset id; the delegate gets a copy and its defaultModeId is set. Unknown ids fail.',
          },
        },
        required: ['action', 'name', 'role', 'instructions', 'tools'],
      },
      gate: agentCreatePermissionsGate,
      execute: (raw, execCtx) => runGuard(() => executeCreate(deps, raw, execCtx)),
    }),
    delegateAgentsTool(),
  ];
}
