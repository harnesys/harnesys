import { formatAgentTargets, resolveAgentTarget } from '../../application/agent-target-resolve.ts';
import type { AgentCatalogSummary } from '../../ports/agents-catalog.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { agentManagePermissionsGate } from './agent-permissions.ts';
import {
  AGENT_ID_INPUT,
  agentUpdateDescription,
  applyAgentUpdate,
  hasManageAction,
  invalidManageActionError,
  MANAGE_ACTIONS,
  UPDATE_INPUT_PROPERTIES,
} from './create-agent-update-tool.ts';
import type { CreateAgentsToolsParams } from './create-agents-tools.ts';
import { runGuard } from './run-guard.ts';
import { scopeFor } from './scope-for.ts';

const DELETE_DESCRIPTION =
  'action "delete": remove your own delegate that is not running anywhere; project UI manages top-level agents. ' +
  'Refuses an agent with an active run (stop it in its thread first). ' +
  'agentId accepts an exact id, a unique id prefix (8+ chars), or a name — unknown/ambiguous targets and agents you do not own fail here with an error. ' +
  'Returns { removed, name }.';

function notYourDelegate(
  name: string,
  verb: 'removed',
): {
  error: string;
} {
  return {
    error: `"${name}" is not your delegate; only delegates created by you can be ${verb} here (top-level agents are managed in the project UI).`,
  };
}

type OwnedDelegate =
  | {
      row: AgentCatalogSummary;
    }
  | {
      error: string;
    };

function resolveOwnedDelegate(
  query: string,
  rows: AgentCatalogSummary[],
  currentAgentId: string,
  verb: 'removed',
): OwnedDelegate {
  const roster = rows.map((row) => ({ id: row.id, name: row.name }));
  const hit = resolveAgentTarget(query, roster);
  if ('error' in hit) {
    if (hit.error.startsWith('ambiguous')) {
      return hit;
    }
    const mine = rows
      .filter((row) => row.parentId === currentAgentId)
      .map((row) => ({ id: row.id, name: row.name }));
    const available = formatAgentTargets(mine) || '(none)';
    return {
      error:
        `unknown target "${query}": no such agent in your scope — it may be a typo, already deleted, or owned by another agent ` +
        `(top-level agents are managed in the project UI). Your delegates: ${available}`,
    };
  }
  const row = rows.find((r) => r.id === hit.id);
  if (!row) {
    return { error: `unknown target "${query}"` };
  }
  if (row.parentId !== currentAgentId) {
    return notYourDelegate(row.name, verb);
  }
  return { row };
}

function deleteUnexpectedFieldsError(input: Record<string, unknown>): string | null {
  const unexpected = Object.keys(input).filter((key) => key !== 'action' && key !== 'agentId');
  if (unexpected.length === 0) {
    return null;
  }
  const fields = unexpected.map((key) => `"${key}"`).join(', ');
  return `agents_manage action "delete" does not accept ${fields}; pass only agentId, or use action "update" to patch those fields.`;
}

async function applyDelete(
  deps: CreateAgentsToolsParams,
  raw: unknown,
  ctx: {
    agentId?: string;
  },
): Promise<
  | {
      removed: string;
      name: string;
    }
  | {
      error: string;
    }
> {
  const removeFn = deps.agents.remove;
  if (!removeFn) {
    return { error: 'agents_manage action "delete" is not available in this host' };
  }
  const input = (raw ?? {}) as {
    agentId?: unknown;
  };
  if (typeof input.agentId !== 'string' || !input.agentId) {
    return { error: 'agentId must be a non-empty string' };
  }
  const scope = scopeFor(deps, ctx);
  const rows = await deps.agents.list(scope);
  const target = resolveOwnedDelegate(input.agentId, rows, scope.agentId, 'removed');
  if ('error' in target) {
    return target;
  }
  const res = await removeFn.call(deps.agents, scope, target.row.id);
  if ('error' in res) {
    return res;
  }
  return { removed: target.row.id, name: target.row.name };
}

function manageDescription(deps: CreateAgentsToolsParams): string {
  return (
    'Manage an existing agent by action. Host runtime only: placed/fleet runs return an actionable error instead of writing. ' +
    `action "update": ${agentUpdateDescription(deps)} ` +
    DELETE_DESCRIPTION
  );
}

export function createAgentLifecycleTools(deps: CreateAgentsToolsParams): ToolDefinition[] {
  if (deps.agents !== undefined && !deps.agents.patch && !deps.agents.remove) {
    return [];
  }
  return [
    tool('agents_manage', {
      group: 'agents',
      operations: ['agents'],
      sideEffect: 'write',
      description: manageDescription(deps),
      input: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...MANAGE_ACTIONS],
            description:
              'update patches an existing agent (name/role/instructions/model/status/hooks/config/permissions/guards); delete removes your own delegate.',
          },
          ...AGENT_ID_INPUT,
          ...UPDATE_INPUT_PROPERTIES,
        },
        required: ['action', 'agentId'],
      },
      gate: agentManagePermissionsGate,
      execute: (raw, ctx) =>
        runGuard(async () => {
          const input = (raw ?? {}) as Record<string, unknown>;
          const action = input.action;
          if (!hasManageAction(action)) {
            return { error: invalidManageActionError(action) };
          }
          if (action === 'update') {
            const { action: _action, ...rest } = input;
            return await applyAgentUpdate(deps, rest, ctx);
          }
          const unexpected = deleteUnexpectedFieldsError(input);
          if (unexpected !== null) {
            return { error: unexpected };
          }
          return await applyDelete(deps, input, ctx);
        }),
    }),
  ];
}
