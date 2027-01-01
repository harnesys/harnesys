import { resolveAgentTarget } from '../../application/agent-target-resolve.ts';
import type { AgentCatalogSummary } from '../../ports/agents-catalog.ts';
import { type AgentsUpdateInput, collectPatch } from './agent-update-collect.ts';
import type { CreateAgentsToolsParams } from './create-agents-tools.ts';
import { HOOKS_INPUT, MAX_STOP_ATTEMPTS_INPUT } from './hooks-json-schema.ts';
import { scopeFor } from './scope-for.ts';
import { TOOL_GUARD_RULES_SCHEMA } from './tool-guard-schema.ts';

export const AGENT_ID_INPUT = {
  agentId: { type: 'string', description: 'Agent id or name from agents_list' },
};

export const MANAGE_ACTIONS = ['update', 'delete'] as const;
export type ManageAction = (typeof MANAGE_ACTIONS)[number];

export function hasManageAction(value: unknown): value is ManageAction {
  return typeof value === 'string' && (MANAGE_ACTIONS as readonly unknown[]).includes(value);
}

export function invalidManageActionError(action: unknown): string {
  const shown = JSON.stringify(action) ?? String(action);
  return `unknown action: ${shown}; valid actions: ${MANAGE_ACTIONS.join(', ')}. Use action "update" to patch name/role/instructions/model/status/hooks/config/permissions/guards, or action "delete" to remove your own delegate.`;
}

export const UPDATE_INPUT_PROPERTIES = {
  name: { type: 'string', description: 'New display name' },
  role: { type: 'string', description: 'New role label (not unique)' },
  instructions: {
    type: 'string',
    description: 'New system instructions',
  },
  model: {
    type: 'object',
    description: 'Model ref; rewrites the graph default node (generation is a create-only field)',
    properties: {
      provider: { type: 'string' },
      model: { type: 'string' },
      effort: { type: 'string' },
    },
    required: ['provider', 'model'],
    additionalProperties: false,
  },
  status: {
    type: 'string',
    enum: ['active', 'archived'],
    description:
      'active = runs and can be assigned; archived = out of service: its actor shows inactive and cannot be assigned to issues or threads. Restore an archived agent with "active" — there is no "inactive" agent status.',
  },
  executionProfileId: { type: 'string', nullable: true },
  hooks: HOOKS_INPUT,
  maxStopAttempts: MAX_STOP_ATTEMPTS_INPUT,
  config: { type: 'object' },
  permissions: {
    type: 'object',
    description:
      'Full replacement of the stored permission map keyed by tool:<toolName> or tool:<toolName>:<action>; {} resets to defaults',
    propertyNames: { pattern: '^tool:[^:]+(?::.+)?$' },
    additionalProperties: { type: 'string', enum: ['allow', 'ask', 'deny'] },
  },
  guards: {
    ...TOOL_GUARD_RULES_SCHEMA,
    description:
      'Full replacement of the stored tool guard rules (max 100; [] clears them). Rules run before tool gates and permissions, first match wins; allow only lifts guard denials, deny blocks with a clear error.',
  },
};

type PatchTarget =
  | {
      row: AgentCatalogSummary;
    }
  | {
      error: string;
    };

function resolvePatchTarget(query: string, rows: AgentCatalogSummary[]): PatchTarget {
  const roster = rows.filter((row) => !row.plugin).map((row) => ({ id: row.id, name: row.name }));
  const hit = resolveAgentTarget(query, roster);
  if ('error' in hit) {
    return hit;
  }
  const row = rows.find((r) => r.id === hit.id);
  if (!row) {
    return { error: `unknown target "${query}"` };
  }
  return { row };
}

function notOwnedDelegate(name: string): { error: string } {
  return {
    error:
      `"${name}" is not your delegate; this host limits agents_manage action "update" to delegates created by you ` +
      '(top-level agents are managed in the project UI).',
  };
}

export async function applyAgentUpdate(
  deps: CreateAgentsToolsParams,
  raw: unknown,
  ctx: {
    agentId?: string;
  },
): Promise<{ agentId: string } | { error: string }> {
  const patchFn = deps.agents.patch;
  if (!patchFn) {
    return { error: 'agents_manage action "update" is not available in this host' };
  }
  const input = (raw ?? {}) as AgentsUpdateInput;
  if (typeof input.agentId !== 'string' || !input.agentId) {
    return { error: 'agentId must be a non-empty string' };
  }
  const scope = scopeFor(deps, ctx);
  const rows = await deps.agents.list(scope);
  const target = resolvePatchTarget(input.agentId, rows);
  if ('error' in target) {
    return target;
  }
  if (deps.ownDelegatesOnly === true && target.row.parentId !== scope.agentId) {
    return notOwnedDelegate(target.row.name);
  }
  const collected = collectPatch(input);
  if ('error' in collected) {
    return collected;
  }
  if (Object.keys(collected.patch).length === 0) {
    return { error: 'nothing to update' };
  }
  await patchFn.call(deps.agents, scope, target.row.id, collected.patch);
  return { agentId: target.row.id };
}

export function agentUpdateDescription(deps: CreateAgentsToolsParams): string {
  const scope =
    deps.ownDelegatesOnly === true
      ? 'Patch delegates created by you (this host limits agents_manage action "update" to them; top-level agents are managed in the project UI): '
      : 'Patch any agent in the org (top-level and delegates; full parity with the project UI config): ';
  const prefix =
    'Host runtime only: placed/fleet runs return an actionable error instead of writing. ' +
    'Patchable fields are the input properties besides agentId (at least one required); omitted fields stay as they are, but permissions and guards replace the stored value wholesale. ' +
    'permissions always asks the user for approval (passing it inside config fails); guards are declarative allow/deny rules by tool and path glob. ';
  return (
    scope +
    prefix +
    'Capability fields (tools, budget, skills, defaultModeId, mcpServers, enabledPlugins, sharedSourceIds, sourceLevels, secretNames) are managed through agent_change_set and are rejected here with a pointer; ' +
    'use agent_change_set for capability changes so the expansion gate and diff are recorded (self changes need self-administration enabled in your own settings; another agent needs its owner approval). ' +
    'parentId and budgetUsdDaily are owner-only here: reparenting and the daily USD cap are changed in the project UI. ' +
    'graph/modes and their *Json keys are owner-only and rejected — use the project UI. ' +
    'Ownership is not changed here: use org_agent_owner_set with an active person actorId. ' +
    'agentId accepts an exact id, a unique id prefix (8+ chars), or a name; unknown targets, plugin agents and ambiguous names fail with an error. ' +
    'Returns { agentId }.'
  );
}
