import { resolveAgentTarget } from '../../application/agent-target-resolve.ts';
import type { AgentCatalogSummary } from '../../ports/agents-catalog.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { permissionsAskGate } from './agent-permissions.ts';
import { type AgentsUpdateInput, collectPatch } from './agent-update-collect.ts';
import type { CreateAgentsToolsParams } from './create-agents-tools.ts';
import { HOOKS_INPUT } from './hooks-json-schema.ts';
import { runGuard } from './run-guard.ts';
import { scopeFor } from './scope-for.ts';

export const AGENT_ID_INPUT = {
  agentId: { type: 'string', description: 'Agent id or name from agents_list' },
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
      `"${name}" is not your delegate; this host limits agents_update to delegates created by you ` +
      '(top-level agents are managed in the project UI).',
  };
}

async function applyUpdate(
  deps: CreateAgentsToolsParams,
  raw: unknown,
  ctx: {
    agentId?: string;
  },
): Promise<{ agentId: string } | { error: string }> {
  const patchFn = deps.agents.patch;
  if (!patchFn) {
    return { error: 'agents_update is not available in this host' };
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

function updateDescription(deps: CreateAgentsToolsParams): string {
  const scope =
    deps.ownDelegatesOnly === true
      ? 'Patch delegates created by you (this host limits agents_update to them; top-level agents are managed in the project UI): '
      : 'Patch any agent in the org (top-level and delegates; full parity with the project UI config): ';
  const prefix =
    'Host runtime only: placed/fleet runs return an actionable error instead of writing. ' +
    'Patchable fields are the input properties besides agentId (at least one required); omitted fields stay as they are, but permissions replace the stored value wholesale. ' +
    'permissions always asks the user for approval (passing them inside config fails). ';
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

export function agentUpdateTool(deps: CreateAgentsToolsParams): ToolDefinition {
  return tool('agents_update', {
    group: 'agents',
    operations: ['agents'],
    sideEffect: 'write',
    description: updateDescription(deps),
    input: {
      type: 'object',
      properties: {
        ...AGENT_ID_INPUT,
        name: { type: 'string', description: 'New display name' },
        role: { type: 'string', description: 'New role label (not unique)' },
        instructions: {
          type: 'string',
          description: 'New system instructions',
        },
        model: {
          type: 'object',
          description:
            'Model ref; rewrites the graph default node (generation is a create-only field)',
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
        config: { type: 'object' },
        permissions: {
          type: 'object',
          description: 'Full replacement of the stored permission map; {} resets to defaults',
          additionalProperties: { type: 'string', enum: ['allow', 'ask', 'deny'] },
        },
      },
      required: ['agentId'],
    },
    gate: permissionsAskGate,
    execute: (raw, ctx) => runGuard(() => applyUpdate(deps, raw, ctx)),
  });
}
