import type { AgentChangeSetInput } from '../../domain/agent-administration.ts';
import { type ToolCallGate, type ToolDefinition, tool } from '../../ports/tools.ts';
import {
  type ChangeToolChanges,
  mapChangeSetResult,
  mapRevertResult,
  resolveChanges,
} from './agent-change-source-paths.ts';
import { agentsGetInputSchema, readAgentDetails } from './agents-get-details.ts';
import { budgetJsonSchema } from './budget-json-schema.ts';
import { runChangeSetTool } from './change-set-park.ts';
import type { CreateAgentsToolsParams } from './create-agents-tools.ts';
import { modeJsonSchema } from './mode-json-schema.ts';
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
  'sharedSourcePaths',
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

function hasDefinedChange(record: ChangeToolChanges): boolean {
  return Object.entries(record).some(([, entry]) => entry !== undefined);
}

function validateSharedSourcePaths(record: ChangeToolChanges): string | null {
  const paths = record.sharedSourcePaths;
  if (paths === undefined) {
    return null;
  }
  const valid =
    Array.isArray(paths) && paths.every((path) => typeof path === 'string' && path.startsWith('/'));
  return valid ? null : 'changes.sharedSourcePaths must be an array of absolute source roots';
}

function validateSourceLevels(value: unknown): string | null {
  if (value === undefined) {
    return null;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return 'changes.sourceLevels must be an object keyed by absolute source path';
  }
  for (const [path, level] of Object.entries(value)) {
    if (!path.startsWith('/') || (level !== 'read' && level !== 'edit')) {
      return `changes.sourceLevels.${path || '<empty>'} must be read|edit keyed by an absolute source path`;
    }
  }
  return null;
}

function validateChanges(value: unknown): { changes: ChangeToolChanges } | { error: string } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {
      error: `changes must be an object with at least one of: ${CHANGE_FIELDS.join(', ')}`,
    };
  }
  const record = value as ChangeToolChanges & { sharedSourceIds?: unknown };
  if (record.sharedSourceIds !== undefined) {
    return {
      error:
        'changes.sharedSourceIds is no longer accepted: pass sharedSourcePaths (absolute source roots)',
    };
  }
  if (!hasDefinedChange(record)) {
    return {
      error: `changes requires at least one change: ${CHANGE_FIELDS.join(', ')}; omit fields you do not change`,
    };
  }
  const pathsError = validateSharedSourcePaths(record);
  if (pathsError !== null) {
    return { error: pathsError };
  }
  const levelsError = validateSourceLevels(record.sourceLevels);
  if (levelsError !== null) {
    return { error: levelsError };
  }
  return { changes: record };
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
    changes: await resolveChanges(deps, scope, changes.changes),
    reason: reason.reason,
  };
  const result = await changeSet.call(
    deps.agents,
    scope,
    request,
    ctx.runId ?? null,
    ctx.threadId ?? null,
  );
  return await mapChangeSetResult(deps, scope, result);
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
  const result = await changeRevert.call(deps.agents, scope, changeId.value, ctx.runId ?? null);
  return await mapRevertResult(deps, scope, result);
}

export function createAgentChangeTools(deps: CreateAgentsToolsParams): ToolDefinition[] {
  return [
    tool('agents_get', {
      group: 'agents',
      sideEffect: 'read',
      description:
        'Read one agent as the self-administration model sees it: budget, permissions, skills, tools, modeId/mode, local modes, sharedSourcePaths + path-keyed sourceLevels (the source grants this agent holds), exposure {default, direct, deferred}, grants [{name, exposure, gate, source, state}] where exposure is null unless the tool is granted, and verification {unverifiedTools, deadRefs}. agentId accepts an exact id, a unique id prefix (8+ chars), or a name and defaults to you. Optional sections limits the response to exactly the requested fields (nothing else is included): identity → id, name, role, level, parentId, status, owner; instructions → instructions; budget → budget; permissions → permissions; skills → skills; tools → tools; modes → modeId, mode; exposure → exposure; sources → sharedSourcePaths, sourceLevels (and sourcesPathUnavailable when present); grants → grants plus pagination metadata; verification → verification. Omitted sections returns the full details object. Grants filters (apply when grants is included): grantsQuery (case-insensitive name substring), grantsState (tool state or all), grantsExposure (direct|deferred|none|all; none = no granted exposure), grantsSource (core|pack|mcp|host|all), grantsGroup (exact group), grantsSort (name|state|source|exposure|gate, default name), grantsLimit (1..500, default 100), grantsOffset (>=0, default 0). With grants filters or sections including grants the response carries grantsTotal, grantsCount, grantsOffset, grantsLimit and grantsNextOffset when more rows remain; without any parameters the full stored response is returned unchanged. Use it before and after agent_change_set to see the real capability delta.',
      input: agentsGetInputSchema(),
      execute: (raw, ctx) => runGuard(() => readAgentDetails(deps, raw, ctx)),
    }),
    tool('agent_change_set', {
      group: 'agents',
      operations: ['agents'],
      sideEffect: 'write',
      description:
        "Request a capability change on an agent as one recorded change-set: tools, exposure, budget, skills, permissions, modeId, modes, mcpServers, enabledPlugins, sharedSourcePaths, sourceLevels or secretNames. Use agents_update for name/role/instructions/model/status/hooks and agent_change_revert to undo an applied change. Self changes require self-administration enabled in your settings; changing another agent is always allowed and becomes a pending approval for its owner. A self change that only narrows capability, or an exact undo of your most recent self-applied change, is written to stored config at once; anything else that expands capability, or targets another agent, becomes a pending owner approval with the full diff. Applied changes take effect from the next run. A change needing owner approval parks this run: the call returns no result, your turn ends there, and the owner's decision starts a new run carrying the outcome and updated capabilities — finish work that must happen in this run first; do not poll for the decision or try to continue in the parked run. The generic agents ask gate is skipped (the change-set gate and approval are the control), but a deny permission still blocks. List and object change fields replace the stored value (null clears tools, budget or modes); sharedSourcePaths are absolute source roots resolved on this run host and sourceLevels is keyed by those paths (path errors are on the schema fields); capabilityDelta.sourcesAdded/sourceLevelsUpgraded and the returned diff render paths. reason is required (1..1000 chars). Returns { changeId, status: applied, effectiveFrom: next-run, note, capabilityDelta, diff }; when approval is required the run parks instead of returning. Read agents_get before and after. Load the agent-creator skill and its references for modes, budgets and approval details.",
      input: {
        type: 'object',
        properties: {
          agentId: {
            type: 'string',
            description:
              'Agent id from agents_list/agents_get, unique id prefix (8+ chars), or name; use your own id/name for self changes',
          },
          changes: {
            type: 'object',
            description:
              'At least one capability field; provided fields replace the stored value (null clears tools, budget or modes); omitted fields stay unchanged',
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
              skills: {
                type: 'array',
                items: { type: 'string' },
                description: 'Replacement list of org skill names granted to the agent',
              },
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
              modes: {
                type: ['array', 'null'],
                maxItems: 20,
                items: modeJsonSchema(),
                description:
                  'Replacement list of agent-local modes (null clears them); each mode needs id and name plus optional description, instructions, skills, tools, permissions, exposure, exposureDefault. Removing the current default local mode requires modeId: null or another mode.',
              },
              mcpServers: {
                type: 'array',
                items: { type: 'string' },
                description: 'Replacement list of MCP server ids granted to the agent',
              },
              enabledPlugins: {
                type: 'object',
                additionalProperties: { type: 'boolean' },
                description: 'Replacement map of plugin id to enabled boolean',
              },
              sharedSourcePaths: {
                type: 'array',
                items: { type: 'string', minLength: 1 },
                description:
                  'Replacement source grants by absolute source root on this run host; a worktree path is SOURCE_PATH_IS_WORKTREE, an unknown or unreadable path is SOURCE_PATH_NOT_FOUND',
              },
              sourceLevels: {
                type: 'object',
                additionalProperties: { type: 'string', enum: ['read', 'edit'] },
                description:
                  'Per-source read|edit levels keyed by the same absolute source roots as sharedSourcePaths',
              },
              secretNames: {
                type: 'array',
                items: { type: 'string' },
                description: 'Replacement list of secret names the agent may use',
              },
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
      execute: (raw, ctx) => runChangeSetTool(() => applyChangeSet(deps, raw, ctx)),
    }),
    tool('agent_change_revert', {
      group: 'agents',
      operations: ['agents'],
      sideEffect: 'write',
      description:
        'Revert an applied update change to your own agent. Restores the exact before state recorded in the change; the restore does not affect the current run, it takes effect from the next run. Refuses with AGENT_CHANGE_CONFLICT when the agent has changed since, and delete changes are not revertible. Changes to another agent can only be reverted by the owner. The generic agents ask gate is skipped, but a deny permission still blocks. Returns {restored: true, effectiveFrom: next-run, note, diff} with source grants rendered as sharedSourcePaths and path-keyed sourceLevels.',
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
