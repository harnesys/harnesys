import { validateToolPolicyMap } from '../../application/permissions.ts';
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
  if (record.permissions !== undefined) {
    const permissions = validateToolPolicyMap(record.permissions, 'changes.permissions');
    if ('error' in permissions) {
      return { error: permissions.error };
    }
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
        'Read one agent as the self-administration model sees it: budget, permissions, guards, skills, tools, modeId/mode, local modes, sharedSourcePaths + path-keyed sourceLevels (the source grants this agent holds), exposure {default, direct, deferred}, grants [{name, exposure, gate, source, state}] where exposure is null unless the tool is granted, and verification {unverifiedTools, deadRefs}. agentId accepts an exact id, a unique id prefix (8+ chars), or a name and defaults to you. Optional sections limits the response to exactly the requested fields (nothing else is included): identity → id, name, role, level, parentId, status, owner; instructions → instructions; budget → budget; permissions → permissions; guards → guards; skills → skills; tools → tools; modes → modeId, mode; exposure → exposure; sources → sharedSourcePaths, sourceLevels (and sourcesPathUnavailable when present); grants → grants plus pagination metadata; verification → verification. Omitted sections returns the full details object. Grants filters (apply when grants is included): grantsQuery (case-insensitive name substring), grantsState (tool state or all), grantsExposure (direct|deferred|none|all; none = no granted exposure), grantsSource (core|pack|mcp|host|all), grantsGroup (exact group), grantsSort (name|state|source|exposure|gate, default name), grantsLimit (1..500, default 100), grantsOffset (>=0, default 0). With grants filters or sections including grants the response carries grantsTotal, grantsCount, grantsOffset, grantsLimit and grantsNextOffset when more rows remain; without any parameters the full stored response is returned unchanged. Use it before and after agent_change_set to see the real capability delta.',
      input: agentsGetInputSchema(),
      execute: (raw, ctx) => runGuard(() => readAgentDetails(deps, raw, ctx)),
    }),
    tool('agent_change_set', {
      group: 'agents',
      operations: ['agents'],
      sideEffect: 'write',
      description:
        'Request a capability change on an agent as one recorded change-set. changes takes at least one of tools, exposure, budget, skills, permissions, modeId, modes, mcpServers, enabledPlugins, sharedSourcePaths, sourceLevels, secretNames; fields replace stored values (null clears tools/budget/modes). Use agents_manage action "update" for other fields and agent_change_revert to undo. Self changes need self-administration enabled in your settings; another agent needs its owner\'s approval. A self narrowing or exact undo of your latest self-applied change applies at once; any expansion or cross-agent change becomes one pending owner approval with the full diff. Applied changes take effect from the next run. A pending approval parks this run (no result; the owner\'s decision starts a new run with the outcome and updated capabilities) — finish current-run work first, never poll or continue in the parked run. The derived agents ask gate is skipped (the change-set gate and approval control it), but explicit tool:<name>/tool:<name>:<action> ask policies still prompt and a deny permission still blocks. sharedSourcePaths are absolute source roots on this run host; sourceLevels is keyed by those paths; capabilityDelta.sourcesAdded/sourceLevelsUpgraded and diff render paths. reason is required (1..1000 chars). Returns { changeId, status: applied, effectiveFrom: next-run, note, capabilityDelta, diff }; a pending approval parks instead. Read agents_get before/after; agent-creator skill has field, mode and budget details.',
      input: {
        type: 'object',
        properties: {
          agentId: {
            type: 'string',
            description: 'Agent id, 8+ id prefix or name; your own for self changes',
          },
          changes: {
            type: 'object',
            description:
              'At least one field; replaces stored values, null clears tools/budget/modes. Details: agent-creator skill §12',
            properties: {
              tools: { type: ['array', 'null'], items: { type: 'string' } },
              exposure: {
                type: 'object',
                properties: {
                  default: { type: 'string', enum: ['direct', 'deferred'] },
                  direct: { type: 'array', items: { type: 'string' } },
                  deferred: { type: 'array', items: { type: 'string' } },
                },
                additionalProperties: false,
              },
              budget: {
                ...budgetJsonSchema({ policyEnum: ['ask', 'error'] }),
                type: ['object', 'null'],
              },
              skills: { type: 'array', items: { type: 'string' } },
              permissions: {
                type: 'object',
                description:
                  'Replacement permission map: tool:<toolName> and tool:<toolName>:<action> keys → allow|ask|deny',
                propertyNames: { pattern: '^tool:[^:]+(?::.+)?$' },
                additionalProperties: { type: 'string', enum: ['allow', 'ask', 'deny'] },
              },
              modeId: { type: ['string', 'null'] },
              modes: { type: ['array', 'null'], maxItems: 20, items: modeJsonSchema() },
              mcpServers: { type: 'array', items: { type: 'string' } },
              enabledPlugins: { type: 'object', additionalProperties: { type: 'boolean' } },
              sharedSourcePaths: { type: 'array', items: { type: 'string', minLength: 1 } },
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
            description: 'Why (1..1000 chars), shown on the approval card',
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
        'Revert an applied update change to your own agent. Restores the exact before state recorded in the change; the restore does not affect the current run, it takes effect from the next run. Refuses with AGENT_CHANGE_CONFLICT when the agent has changed since, and delete changes are not revertible. Changes to another agent can only be reverted by the owner. The derived agents ask gate is skipped, but explicit tool:<name>/tool:<name>:<action> ask policies still prompt and a deny permission still blocks. Returns {restored: true, effectiveFrom: next-run, note, diff} with source grants rendered as sharedSourcePaths and path-keyed sourceLevels.',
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
