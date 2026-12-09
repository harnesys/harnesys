import type {
  AgentChangeSetChanges,
  AgentChangeSetInput,
} from '../../domain/agent-administration.ts';
import { AskUserInterrupt } from '../../domain/errors.ts';
import type { JsonSchema } from '../../domain/json-schema.ts';
import { type ToolCallGate, type ToolDefinition, tool } from '../../ports/tools.ts';
import { budgetJsonSchema } from './budget-json-schema.ts';
import type { CreateAgentsToolsParams } from './create-agents-tools.ts';
import { runGuard } from './run-guard.ts';
import { scopeFor } from './scope-for.ts';

const CHANGE_FIELDS = [
  'tools',
  'exposure',
  'budget',
  'skills',
  'permissions',
  'modeId',
  'modes',
  'mcpServers',
  'enabledPlugins',
  'sharedSourceIds',
  'sourceLevels',
  'secretNames',
] as const;

function allowGate(): ToolCallGate {
  return { decision: 'allow' };
}

function nonEmptyString(value: unknown, label: string): { value: string } | { error: string } {
  if (typeof value !== 'string' || value.trim() === '') {
    return { error: `${label} must be a non-empty string` };
  }
  return { value: value.trim() };
}

function validateReason(value: unknown): { reason: string } | { error: string } {
  if (typeof value !== 'string') {
    return { error: 'reason is required: a short explanation of the change (1..1000 chars)' };
  }
  const reason = value.trim();
  if (reason.length === 0 || reason.length > 1000) {
    return { error: 'reason is required and must be 1..1000 chars' };
  }
  return { reason };
}

function validateChanges(value: unknown): { changes: AgentChangeSetChanges } | { error: string } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {
      error: `changes must be an object with at least one of: ${CHANGE_FIELDS.join(', ')}`,
    };
  }
  const changes = value as AgentChangeSetChanges;
  const defined = Object.entries(changes).filter(([, entry]) => entry !== undefined);
  if (defined.length === 0) {
    return {
      error: `changes requires at least one change: ${CHANGE_FIELDS.join(', ')}; omit fields you do not change`,
    };
  }
  return { changes };
}

async function applyChangeSet(
  deps: CreateAgentsToolsParams,
  raw: unknown,
  ctx: { agentId?: string; runId?: string; threadId?: string },
): Promise<unknown> {
  const changeSet = deps.agents.changeSet;
  if (!changeSet) {
    return { error: 'agent_change_set is not available in this host' };
  }
  const input = (raw ?? {}) as { agentId?: unknown; changes?: unknown; reason?: unknown };
  const agentId = nonEmptyString(input.agentId, 'agentId');
  if ('error' in agentId) {
    return agentId;
  }
  const changes = validateChanges(input.changes);
  if ('error' in changes) {
    return changes;
  }
  const reason = validateReason(input.reason);
  if ('error' in reason) {
    return reason;
  }
  const scope = scopeFor(deps, ctx);
  const request: AgentChangeSetInput = {
    agentId: agentId.value,
    changes: changes.changes,
    reason: reason.reason,
  };
  return await changeSet.call(deps.agents, scope, request, ctx.runId ?? null, ctx.threadId ?? null);
}

const PENDING_RESUME_SCHEMA: JsonSchema = {
  type: 'object',
  properties: { approved: { type: 'boolean' } },
};

function pendingParkOf(result: unknown): AskUserInterrupt | null {
  if (result === null || typeof result !== 'object') {
    return null;
  }
  const value = result as { changeId?: unknown; status?: unknown };
  if (value.status !== 'pending_approval' || typeof value.changeId !== 'string') {
    return null;
  }
  return new AskUserInterrupt({
    prompt: "A capability change is waiting for the owner's decision.",
    source: 'agent_change',
    interruptId: value.changeId,
    resumeSchema: PENDING_RESUME_SCHEMA,
  });
}

async function applyRevert(
  deps: CreateAgentsToolsParams,
  raw: unknown,
  ctx: { agentId?: string; runId?: string },
): Promise<unknown> {
  const changeRevert = deps.agents.changeRevert;
  if (!changeRevert) {
    return { error: 'agent_change_revert is not available in this host' };
  }
  const input = (raw ?? {}) as { changeId?: unknown };
  const changeId = nonEmptyString(input.changeId, 'changeId');
  if ('error' in changeId) {
    return changeId;
  }
  const scope = scopeFor(deps, ctx);
  return await changeRevert.call(deps.agents, scope, changeId.value, ctx.runId ?? null);
}

async function readDetails(
  deps: CreateAgentsToolsParams,
  raw: unknown,
  ctx: { agentId?: string },
): Promise<unknown> {
  const getDetails = deps.agents.getDetails;
  if (!getDetails) {
    return { error: 'agents_get is not available in this host' };
  }
  const input = (raw ?? {}) as { agentId?: unknown };
  const scope = scopeFor(deps, ctx);
  const requested = input.agentId === undefined ? scope.agentId : input.agentId;
  const agentId = nonEmptyString(requested, 'agentId');
  if ('error' in agentId) {
    return agentId;
  }
  const details = await getDetails.call(deps.agents, scope, agentId.value);
  return details ?? { error: `unknown agent target "${agentId.value}"` };
}

export function createAgentChangeTools(deps: CreateAgentsToolsParams): ToolDefinition[] {
  return [
    tool('agents_get', {
      group: 'agents',
      sideEffect: 'read',
      description:
        'Read one agent as the self-administration model sees it: budget, permissions, skills, tools, modeId/mode, local modes, exposure {default, direct, deferred}, grants [{name, exposure, gate, source, state}] where exposure is null unless the tool is granted, and verification {unverifiedTools, deadRefs}. agentId accepts an exact id, a unique id prefix (8+ chars), or a name and defaults to you. Use it before and after agent_change_set to see the real capability delta.',
      input: {
        type: 'object',
        properties: {
          agentId: {
            type: 'string',
            description: 'Optional target agent; defaults to the calling agent',
          },
        },
      },
      execute: (raw, ctx) => runGuard(() => readDetails(deps, raw, ctx)),
    }),
    tool('agent_change_set', {
      group: 'agents',
      operations: ['agents'],
      sideEffect: 'write',
      description:
        "Request a capability change on an agent as one recorded change-set. Self changes require self-administration enabled in your own settings; changing another agent is always allowed and becomes a pending approval for that agent's owner. Self changes that only narrow capability are written to the agent's stored configuration at once; an exact undo of your own most recent self-applied change is written the same way without approval; anything else that expands capability, or targets another agent in either direction, becomes a pending owner approval with the full diff. A written change takes effect from the next run. A change that needs owner approval parks this run: the call returns no result, your turn ends there, and the owner's decision starts a new run that carries the outcome and the updated capabilities. Finish any work that must happen in this run before you request an approval; do not poll for the decision and do not try to continue in the parked run. The generic agents ask gate is skipped (the change-set gate and approval are the control), but a deny permission still blocks. tools replaces the allowlist (null removes it); exposure {default, direct, deferred} tunes direct vs deferred tools; budget replaces the stored budget (null removes it); skills, mcpServers, enabledPlugins, sharedSourceIds, sourceLevels, secretNames replace those lists; modeId binds an agent-local or org preset mode (null clears); modes replaces the agent-local mode list. reason is required (1..1000 chars). Returns {changeId, status: applied, effectiveFrom: next-run, note, capabilityDelta, diff}; when approval is required the run parks instead of returning. Read agents_get before and after.",
      input: {
        type: 'object',
        properties: {
          agentId: {
            type: 'string',
            description:
              'Agent id, unique id prefix (8+ chars), or name; use your own id/name for self changes',
          },
          changes: {
            type: 'object',
            description: 'At least one capability field; omitted fields stay unchanged',
            properties: {
              tools: {
                type: ['array', 'null'],
                items: { type: 'string' },
                description:
                  'Replacement allowlist of exact tool names from tools_catalog; null removes the allowlist',
              },
              exposure: {
                type: 'object',
                description:
                  'Exposure policy: default direct|deferred, plus per-tool direct/deferred overrides for this agent',
                properties: {
                  default: { type: 'string', enum: ['direct', 'deferred'] },
                  direct: { type: 'array', items: { type: 'string' } },
                  deferred: { type: 'array', items: { type: 'string' } },
                },
                additionalProperties: false,
              },
              budget: {
                ...budgetJsonSchema({
                  policyEnum: ['ask', 'error'],
                  description:
                    'Replacement run budget; at least one limit or policy. null removes the stored budget.',
                }),
                type: ['object', 'null'],
              },
              skills: { type: 'array', items: { type: 'string' } },
              permissions: {
                type: 'object',
                description: 'Replacement op → allow|ask|deny permission map',
                additionalProperties: { type: 'string', enum: ['allow', 'ask', 'deny'] },
              },
              modeId: {
                type: ['string', 'null'],
                description:
                  'Agent-local mode id or org preset id to bind as the default mode; null clears it',
              },
              mcpServers: { type: 'array', items: { type: 'string' } },
              enabledPlugins: {
                type: 'object',
                additionalProperties: { type: 'boolean' },
              },
              sharedSourceIds: { type: 'array', items: { type: 'string' } },
              sourceLevels: {
                type: 'object',
                additionalProperties: { type: 'string', enum: ['read', 'edit'] },
              },
              secretNames: { type: 'array', items: { type: 'string' } },
            },
            additionalProperties: false,
          },
          reason: {
            type: 'string',
            minLength: 1,
            maxLength: 1000,
            description: 'Why this change is needed (1..1000 chars); shown on the approval card',
          },
        },
        required: ['agentId', 'changes', 'reason'],
      },
      gate: allowGate,
      execute: async (raw, ctx) => {
        const result = await runGuard(() => applyChangeSet(deps, raw, ctx));
        const park = pendingParkOf(result);
        if (park !== null) {
          throw park;
        }
        return result;
      },
    }),
    tool('agent_change_revert', {
      group: 'agents',
      operations: ['agents'],
      sideEffect: 'write',
      description:
        'Revert an applied update change to your own agent. Restores the exact before state recorded in the change; the restore does not affect the current run, it takes effect from the next run. Refuses with AGENT_CHANGE_CONFLICT when the agent has changed since, and delete changes are not revertible. Changes to another agent can only be reverted by the owner. The generic agents ask gate is skipped, but a deny permission still blocks. Returns {restored: true, effectiveFrom: next-run, note, diff}.',
      input: {
        type: 'object',
        properties: {
          changeId: {
            type: 'string',
            minLength: 1,
            description: 'Change id returned by agent_change_set',
          },
        },
        required: ['changeId'],
      },
      gate: allowGate,
      execute: (raw, ctx) => runGuard(() => applyRevert(deps, raw, ctx)),
    }),
  ];
}
