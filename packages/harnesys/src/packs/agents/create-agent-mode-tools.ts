import type { AgentModeDefinition } from '../../domain/agent-definition.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { ToolContext, ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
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
    allowedExtra: ['agentId', 'reason'],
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
    allowedExtra: ['agentId', 'reason'],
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

export function createAgentModeTools(deps: CreateAgentsToolsParams): ToolDefinition[] {
  return [
    tool('modes_list', {
      group: 'agents',
      sideEffect: 'read',
      description:
        'List org mode presets and the local modes of one agent: { presets, modes, modeId, agentId, active }. Each mode shows instructions, skills, and the exact tools allowlist. modeId is the agent stored default; active { modeId, source } names the mode the current run gets and the layer that binds it: "thread" (this thread binds the mode in its settings, overriding the agent default), "agent-default" (your stored default mode), "none" (the run gets no mode: nothing binds one, or the binding points at the built-in default mode or at an id that no longer exists). active is omitted when the host cannot read this thread\'s settings or confirm a bound id, so a missing active means unknown, not unbound. A thread-bound active mode can differ from modeId — that is why a run uses a mode the agent does not store. agentId accepts an exact id, a unique id prefix (8+ chars), or a name and defaults to you. Use before modes_create/modes_update/modes_delete/modes_switch or mode_presets_create/mode_presets_update/mode_presets_delete.',
      input: {
        type: 'object',
        properties: {
          agentId: { type: 'string', description: 'Target agent; defaults to the calling agent.' },
        },
        additionalProperties: false,
      },
      execute: (raw, ctx) => runGuard(async () => await listHandler(deps, raw, ctx)),
    }),
    tool('modes_create', {
      group: 'agents',
      sideEffect: 'write',
      description:
        'Create a local execution mode on an agent. Define it by exact tool names from tools_catalog (strict subset of the agent tools; [] means no project tools, omit/null keeps every agent tool), not by packs. Optional exposure maps exact tool names to direct|deferred and exposureDefault sets direct|deferred for the rest of the mode. A self narrowing is written to the stored config at once and takes effect from the next run; another agent or an expansion becomes a pending owner approval. Read modes_list first. Returns the change-set result { changeId, status, effectiveFrom, note, diff, capabilityDelta }.',
      input: {
        type: 'object',
        properties: {
          agentId: { type: 'string', description: 'Target agent; defaults to you.' },
          id: { type: 'string', maxLength: 48 },
          name: { type: 'string', minLength: 1, maxLength: 80 },
          ...MODE_PROPERTIES,
          reason: { type: 'string', minLength: 1, maxLength: 1000 },
        },
        required: ['id', 'name', 'reason'],
        additionalProperties: false,
      },
      execute: (raw, ctx) => runChangeSetTool(async () => await createHandler(deps, raw, ctx)),
    }),
    tool('modes_update', {
      group: 'agents',
      sideEffect: 'write',
      description:
        'Update a local execution mode on an agent. Only the passed fields change; tools null keeps every agent tool, tools [] removes all project tools, permissions null clears the map, exposure null clears per-tool exposure overrides, exposureDefault null clears the default exposure. Omitted fields keep their current values. Tools are exact names (strict subset), never packs. A self narrowing is written to the stored config at once and takes effect from the next run; another agent or an expansion becomes a pending owner approval. Read modes_list first. To move this thread to another mode instead of editing one, use modes_switch. Returns the change-set result.',
      input: {
        type: 'object',
        properties: {
          agentId: { type: 'string', description: 'Target agent; defaults to you.' },
          id: { type: 'string', maxLength: 48 },
          name: { type: 'string', minLength: 1, maxLength: 80 },
          ...MODE_PROPERTIES,
          reason: { type: 'string', minLength: 1, maxLength: 1000 },
        },
        required: ['id', 'reason'],
        additionalProperties: false,
      },
      execute: (raw, ctx) => runChangeSetTool(async () => await updateHandler(deps, raw, ctx)),
    }),
    tool('modes_delete', {
      group: 'agents',
      sideEffect: 'write',
      description:
        'Delete a local execution mode from an agent; the agent default mode falls back to the built-in default when it pointed at the deleted mode. Self changes apply immediately; another agent becomes a pending owner approval. Returns the change-set result.',
      input: {
        type: 'object',
        properties: {
          agentId: { type: 'string', description: 'Target agent; defaults to you.' },
          id: { type: 'string', maxLength: 48 },
          reason: { type: 'string', minLength: 1, maxLength: 1000 },
        },
        required: ['id', 'reason'],
        additionalProperties: false,
      },
      execute: (raw, ctx) => runChangeSetTool(async () => await deleteHandler(deps, raw, ctx)),
    }),
    tool('modes_switch', {
      group: 'agents',
      sideEffect: 'write',
      description:
        'Switch this thread to one of your local execution modes for future runs. modeId must be an existing local mode of the calling agent (modes_list shows ids and the active mode); use modes_update to edit a mode, and agent_change_set to change the agent stored default. A switch always becomes a pending owner approval: this run parks, nothing changes in it, and the approval decision starts a new run that uses the new mode. Returns the change-set result { changeId, status, effectiveFrom, note, diff, capabilityDelta }.',
      input: {
        type: 'object',
        properties: {
          modeId: {
            type: 'string',
            description: 'Local mode id of the calling agent; modes_list shows the ids.',
          },
          reason: {
            type: 'string',
            description: 'Why this thread needs the other mode, shown to the owner.',
          },
        },
        required: ['modeId', 'reason'],
        additionalProperties: false,
      },
      execute: (raw, ctx) => runChangeSetTool(async () => await switchHandler(deps, raw, ctx)),
    }),
  ];
}
