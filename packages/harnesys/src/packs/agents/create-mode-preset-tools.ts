import { CreateModePresetBodySchema, UpdateModePresetBodySchema } from '@harnesys/contracts';
import type { SideEffect, ToolContext, ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
import type { CreateAgentsToolsParams } from './create-agents-tools.ts';
import { PRESET_MODE_PROPERTIES, parseModePatch, presetBody, validModeId } from './mode-input.ts';
import { runGuard } from './run-guard.ts';
import { scopeFor } from './scope-for.ts';

type Result<T> = T | { error: string };

export const MODE_PRESET_ACTIONS = ['create', 'update', 'delete'] as const;
export type ModePresetAction = (typeof MODE_PRESET_ACTIONS)[number];

interface ModePresetToolInput {
  action?: unknown;
}

function hasModePresetAction(value: unknown): value is ModePresetAction {
  return typeof value === 'string' && (MODE_PRESET_ACTIONS as readonly unknown[]).includes(value);
}

function invalidActionError(action: unknown): string {
  const shown = JSON.stringify(action) ?? String(action);
  return `unknown action: ${shown}; valid actions: ${MODE_PRESET_ACTIONS.join(', ')}. Use action "create" with id and name to create an org mode preset, "update" with id to patch it, or "delete" with id to remove it.`;
}

function sideEffectForAction(_action: unknown): SideEffect {
  return 'write';
}

function operationsForAction(_action: unknown): string[] {
  return [];
}

async function createPreset(
  deps: CreateAgentsToolsParams,
  raw: unknown,
  ctx: ToolContext,
): Promise<Result<unknown>> {
  if (deps.agents.createModePreset === undefined) {
    return { error: 'mode presets are not writable on this host' };
  }
  const parsed = parseModePatch(raw, true, true, {
    allowExposureDefault: false,
    allowNullExposure: false,
    allowedExtra: ['action', 'installedByDefault'],
  });
  if ('error' in parsed) {
    return parsed;
  }
  const body = presetBody(parsed.patch);
  if ('error' in body) {
    return body;
  }
  return await deps.agents.createModePreset(
    scopeFor(deps, ctx),
    CreateModePresetBodySchema.parse(body.value),
  );
}

async function updatePreset(
  deps: CreateAgentsToolsParams,
  raw: unknown,
  ctx: ToolContext,
): Promise<Result<unknown>> {
  if (deps.agents.updateModePreset === undefined) {
    return { error: 'mode presets are not writable on this host' };
  }
  const input = (raw ?? {}) as Record<string, unknown>;
  const parsed = parseModePatch(input, true, false, {
    allowExposureDefault: false,
    allowNullExposure: false,
    allowedExtra: ['action', 'installedByDefault'],
  });
  if ('error' in parsed) {
    return parsed;
  }
  const body = presetBody(parsed.patch, true);
  if ('error' in body) {
    return body;
  }
  if (input.installedByDefault !== undefined) {
    body.value.installedByDefault = input.installedByDefault === true;
  }
  return await deps.agents.updateModePreset(
    scopeFor(deps, ctx),
    parsed.patch.id ?? '',
    UpdateModePresetBodySchema.parse(body.value),
  );
}

async function deletePreset(
  deps: CreateAgentsToolsParams,
  raw: unknown,
  ctx: ToolContext,
): Promise<Result<unknown>> {
  if (deps.agents.deleteModePreset === undefined) {
    return { error: 'mode presets are not writable on this host' };
  }
  const input = (raw ?? {}) as Record<string, unknown>;
  const id = validModeId(input.id);
  if ('error' in id) {
    return id;
  }
  await deps.agents.deleteModePreset(scopeFor(deps, ctx), id.value);
  return { removed: true };
}

async function executeModePreset(
  deps: CreateAgentsToolsParams,
  raw: unknown,
  ctx: ToolContext,
): Promise<Result<unknown>> {
  const input = (raw ?? {}) as ModePresetToolInput;
  if (!hasModePresetAction(input.action)) {
    return { error: invalidActionError(input.action) };
  }
  if (input.action === 'create') {
    return await createPreset(deps, raw, ctx);
  }
  if (input.action === 'update') {
    return await updatePreset(deps, raw, ctx);
  }
  return await deletePreset(deps, raw, ctx);
}

export function createModePresetTools(deps: CreateAgentsToolsParams): ToolDefinition[] {
  return [
    tool('mode_presets', {
      group: 'agents',
      sideEffect: 'write',
      sideEffectFor: (input) =>
        sideEffectForAction((input as ModePresetToolInput | undefined)?.action),
      operationsFor: (input) =>
        operationsForAction((input as ModePresetToolInput | undefined)?.action),
      description:
        'Manage org mode presets by action. action "create": create an org mode preset (id and name required) from exact tool names, not packs, with optional per-tool exposure overrides (direct|deferred); exposureDefault is agent-local only. action "update": update an org mode preset by id — only the passed fields change; tools null keeps every agent tool, tools [] removes all project tools, exposure replaces the per-tool overrides; built-in presets only accept installedByDefault. action "delete": delete an org mode preset by id; built-in presets cannot be deleted. Installing a preset into an agent stays a separate change on that agent; agents that already installed a preset keep their copy. Writes immediately and is recorded in the org audit. Returns the created preset, the updated preset, or { removed: true }.',
      input: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...MODE_PRESET_ACTIONS],
            description:
              'create = create an org mode preset; update = patch an org mode preset by id; delete = delete an org mode preset by id.',
          },
          id: {
            type: 'string',
            maxLength: 48,
            description: 'create/update/delete: mode preset id.',
          },
          name: {
            type: 'string',
            minLength: 1,
            maxLength: 80,
            description: 'create: preset name; update: replacement name.',
          },
          ...PRESET_MODE_PROPERTIES,
          installedByDefault: { type: 'boolean' },
        },
        required: ['action'],
        additionalProperties: false,
      },
      execute: (raw, ctx) => runGuard(async () => await executeModePreset(deps, raw, ctx)),
    }),
  ];
}
