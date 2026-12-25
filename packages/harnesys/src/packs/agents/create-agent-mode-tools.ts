import type { AgentModeDefinition } from '../../domain/agent-definition.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import { type SideEffect, type ToolContext, type ToolDefinition, tool } from '../../ports/tools.ts';
import { runChangeSetTool } from './change-set-park.ts';
import type { CreateAgentsToolsParams } from './create-agents-tools.ts';
import {
  createMode,
  MODE_PROPERTIES,
  mergeMode,
  parseModePatch,
  validateReason,
  validModeId,
} from './mode-input.ts';
import { runGuard } from './run-guard.ts';
import { scopeFor } from './scope-for.ts';

type Result<T> = T | { error: string };

export const MODES_ACTIONS = ['create', 'update', 'delete', 'switch'] as const;
export type ModesAction = (typeof MODES_ACTIONS)[number];

interface ModesToolInput {
  action?: unknown;
}

function hasModesAction(value: unknown): value is ModesAction {
  return typeof value === 'string' && (MODES_ACTIONS as readonly unknown[]).includes(value);
}

function invalidActionError(action: unknown): string {
  const shown = JSON.stringify(action) ?? String(action);
  return `unknown action: ${shown}; valid actions: ${MODES_ACTIONS.join(', ')}. Use action "create" with id, name and reason to add a local mode, "update" with id and reason to patch it, "delete" with id and reason to remove it, or "switch" with modeId and reason to move this thread to another local mode.`;
}

function sideEffectForAction(_action: unknown): SideEffect {
  return 'write';
}

function operationsForAction(_action: unknown): string[] {
  return [];
}

function targetAgentId(input: Record<string, unknown>, scope: CapabilityScope): Result<string> {
  const requested = input.agentId === undefined ? scope.agentId : input.agentId;
  if (typeof requested !== 'string' || requested.trim() === '') {
    return { error: 'agentId must be a non-empty string' };
  }
  return requested.trim();
}

function localModesOf(deps: CreateAgentsToolsParams, scope: CapabilityScope, agentId: string) {
  return deps.agents.listLocalModes === undefined
    ? undefined
    : deps.agents.listLocalModes(scope, agentId);
}

interface ModeChange {
  deps: CreateAgentsToolsParams;
  scope: CapabilityScope;
  agentId: string;
  modes: AgentModeDefinition[];
  reason: string;
  ctx: ToolContext;
  extra?: { modeId?: string | null };
}

async function changeModes(change: ModeChange): Promise<Result<unknown>> {
  const changeSet = change.deps.agents.changeSet;
  if (!changeSet) {
    return { error: 'mode changes are not available in this host' };
  }
  return await changeSet.call(
    change.deps.agents,
    change.scope,
    {
      agentId: change.agentId,
      changes: { modes: change.modes, ...change.extra },
      reason: change.reason,
    },
    change.ctx.runId ?? null,
    change.ctx.threadId ?? null,
  );
}

async function listHandler(
  deps: CreateAgentsToolsParams,
  raw: unknown,
  ctx: ToolContext,
): Promise<Result<unknown>> {
  const scope = scopeFor(deps, ctx);
  const agentId = targetAgentId((raw ?? {}) as Record<string, unknown>, scope);
  if (typeof agentId !== 'string') {
    return agentId;
  }
  const local = await localModesOf(deps, scope, agentId);
  if (local === undefined) {
    return { error: 'local modes are not available on this host' };
  }
  const presets =
    deps.agents.listModePresets === undefined ? null : await deps.agents.listModePresets(scope);
  return {
    agentId,
    modeId: local.modeId,
    modes: local.modes,
    presets: presets ?? [],
    ...(local.active === undefined ? {} : { active: local.active }),
  };
}

async function createHandler(
  deps: CreateAgentsToolsParams,
  raw: unknown,
  ctx: ToolContext,
): Promise<Result<unknown>> {
  const input = (raw ?? {}) as Record<string, unknown>;
  const scope = scopeFor(deps, ctx);
  const agentId = targetAgentId(input, scope);
  if (typeof agentId !== 'string') {
    return agentId;
  }
  const reason = validateReason(input.reason);
  if ('error' in reason) {
    return reason;
  }
  const parsed = parseModePatch(input, true, true, {
    allowedExtra: ['action', 'agentId', 'reason'],
  });
  if ('error' in parsed) {
    return parsed;
  }
  const local = await localModesOf(deps, scope, agentId);
  if (local === undefined) {
    return { error: 'local modes are not available on this host' };
  }
  if (local.modes.some((mode) => mode.id === parsed.patch.id)) {
    return { error: `mode "${parsed.patch.id}" already exists on ${agentId}` };
  }
  return await changeModes({
    deps,
    scope,
    agentId,
    modes: [...local.modes, createMode(parsed.patch)],
    reason: reason.reason,
    ctx,
  });
}

async function updateHandler(
  deps: CreateAgentsToolsParams,
  raw: unknown,
  ctx: ToolContext,
): Promise<Result<unknown>> {
  const input = (raw ?? {}) as Record<string, unknown>;
  const scope = scopeFor(deps, ctx);
  const agentId = targetAgentId(input, scope);
  if (typeof agentId !== 'string') {
    return agentId;
  }
  const reason = validateReason(input.reason);
  if ('error' in reason) {
    return reason;
  }
  const parsed = parseModePatch(input, true, false, {
    allowedExtra: ['action', 'agentId', 'reason'],
  });
  if ('error' in parsed) {
    return parsed;
  }
  const local = await localModesOf(deps, scope, agentId);
  if (local === undefined) {
    return { error: 'local modes are not available on this host' };
  }
  const current = local.modes.find((mode) => mode.id === parsed.patch.id);
  if (current === undefined) {
    return { error: `mode "${parsed.patch.id}" does not exist on ${agentId}` };
  }
  const next = local.modes.map((mode) =>
    mode.id === current.id ? mergeMode(current, parsed.patch) : mode,
  );
  return await changeModes({ deps, scope, agentId, modes: next, reason: reason.reason, ctx });
}

async function deleteHandler(
  deps: CreateAgentsToolsParams,
  raw: unknown,
  ctx: ToolContext,
): Promise<Result<unknown>> {
  const input = (raw ?? {}) as Record<string, unknown>;
  const scope = scopeFor(deps, ctx);
  const agentId = targetAgentId(input, scope);
  if (typeof agentId !== 'string') {
    return agentId;
  }
  const modeId = validModeId(input.id);
  if ('error' in modeId) {
    return modeId;
  }
  const reason = validateReason(input.reason);
  if ('error' in reason) {
    return reason;
  }
  const local = await localModesOf(deps, scope, agentId);
  if (local === undefined) {
    return { error: 'local modes are not available on this host' };
  }
  if (!local.modes.some((mode) => mode.id === modeId.value)) {
    return { error: `mode "${modeId.value}" does not exist on ${agentId}` };
  }
  return await changeModes({
    deps,
    scope,
    agentId,
    modes: local.modes.filter((mode) => mode.id !== modeId.value),
    reason: reason.reason,
    ctx,
    ...(local.modeId === modeId.value ? { extra: { modeId: null } } : {}),
  });
}

async function switchHandler(
  deps: CreateAgentsToolsParams,
  raw: unknown,
  ctx: ToolContext,
): Promise<Result<unknown>> {
  const input = (raw ?? {}) as Record<string, unknown>;
  const modeId = validModeId(input.modeId);
  if ('error' in modeId) {
    return modeId;
  }
  const reason = validateReason(input.reason);
  if ('error' in reason) {
    return reason;
  }
  if (deps.agents.switchThreadMode === undefined) {
    return { error: 'thread mode switching is not available in this host' };
  }
  return await deps.agents.switchThreadMode(
    scopeFor(deps, ctx),
    { modeId: modeId.value, reason: reason.reason },
    ctx.runId ?? null,
    ctx.threadId ?? null,
  );
}

async function executeModes(
  deps: CreateAgentsToolsParams,
  raw: unknown,
  ctx: ToolContext,
): Promise<Result<unknown>> {
  const input = (raw ?? {}) as ModesToolInput;
  if (!hasModesAction(input.action)) {
    return { error: invalidActionError(input.action) };
  }
  if (input.action === 'create') {
    return await createHandler(deps, raw, ctx);
  }
  if (input.action === 'update') {
    return await updateHandler(deps, raw, ctx);
  }
  if (input.action === 'delete') {
    return await deleteHandler(deps, raw, ctx);
  }
  return await switchHandler(deps, raw, ctx);
}

export function createAgentModeTools(deps: CreateAgentsToolsParams): ToolDefinition[] {
  return [
    tool('modes_list', {
      group: 'agents',
      sideEffect: 'read',
      description:
        'List org mode presets and the local modes of one agent: { presets, modes, modeId, agentId, active }. Each mode shows instructions, skills, and the exact tools allowlist. modeId is the agent stored default; active { modeId, source } names the mode the current run gets and the layer that binds it: "thread" (this thread binds the mode in its settings, overriding the agent default), "agent-default" (your stored default mode), "none" (the run gets no mode: nothing binds one, or the binding points at the built-in default mode or at an id that no longer exists). active is omitted when the host cannot read this thread\'s settings or confirm a bound id, so a missing active means unknown, not unbound. A thread-bound active mode can differ from modeId — that is why a run uses a mode the agent does not store. agentId accepts an exact id, a unique id prefix (8+ chars), or a name and defaults to you. Use before modes action create/update/delete/switch or mode_presets action create/update/delete.',
      input: {
        type: 'object',
        properties: {
          agentId: { type: 'string', description: 'Target agent; defaults to the calling agent.' },
        },
        additionalProperties: false,
      },
      execute: (raw, ctx) => runGuard(async () => await listHandler(deps, raw, ctx)),
    }),
    tool('modes', {
      group: 'agents',
      sideEffect: 'write',
      sideEffectFor: (input) => sideEffectForAction((input as ModesToolInput | undefined)?.action),
      operationsFor: (input) => operationsForAction((input as ModesToolInput | undefined)?.action),
      description:
        'Manage local execution modes of an agent by action. action "create": create a local execution mode (id, name and reason required) from exact tool names from tools_catalog (strict subset of the agent tools; [] means no project tools, omit/null keeps every agent tool), not by packs; optional exposure maps exact tool names to direct|deferred and exposureDefault sets direct|deferred for the rest of the mode. action "update": update a local execution mode by id — only the passed fields change; tools null keeps every agent tool, tools [] removes all project tools, permissions null clears the map, exposure null clears per-tool exposure overrides, exposureDefault null clears the default exposure; omitted fields keep their current values; tools are exact names (strict subset), never packs. action "delete": delete a local execution mode from an agent; the agent default mode falls back to the built-in default when it pointed at the deleted mode. action "switch": switch this thread to one of your local execution modes for future runs; modeId must be an existing local mode of the calling agent (modes_list shows ids and the active mode); always becomes a pending owner approval: this run parks, nothing changes in it, and the approval decision starts a new run that uses the new mode. Read modes_list first. Create/update/delete: a self narrowing is written to the stored config at once and takes effect from the next run; another agent or an expansion becomes a pending owner approval. Use agent_change_set to change the agent stored default. Returns the change-set result { changeId, status, effectiveFrom, note, diff, capabilityDelta }.',
      input: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...MODES_ACTIONS],
            description:
              'create = add a local mode to an agent; update = patch a local mode by id; delete = remove a local mode by id; switch = move this thread to another local mode of the calling agent (owner approval).',
          },
          agentId: {
            type: 'string',
            description: 'create/update/delete: target agent; defaults to you.',
          },
          id: {
            type: 'string',
            maxLength: 48,
            description:
              'create/update/delete: local mode id (lowercase letters, digits, dash or underscore; "default" is reserved).',
          },
          name: {
            type: 'string',
            minLength: 1,
            maxLength: 80,
            description: 'create (required) / update: mode display name.',
          },
          ...MODE_PROPERTIES,
          modeId: {
            type: 'string',
            description:
              'switch: local mode id of the calling agent; modes_list shows the ids and the active mode.',
          },
          reason: {
            type: 'string',
            minLength: 1,
            maxLength: 1000,
            description:
              'Why this change or mode switch is needed; shown to the owner on approval.',
          },
        },
        required: ['action'],
        additionalProperties: false,
      },
      execute: (raw, ctx) => runChangeSetTool(async () => await executeModes(deps, raw, ctx)),
    }),
  ];
}
