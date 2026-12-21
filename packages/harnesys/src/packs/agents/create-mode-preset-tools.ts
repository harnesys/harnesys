import { CreateModePresetBodySchema, UpdateModePresetBodySchema } from '@harnesys/contracts';
import type { ToolContext, ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
import type { CreateAgentsToolsParams } from './create-agents-tools.ts';
import { PRESET_MODE_PROPERTIES, parseModePatch, presetBody, validModeId } from './mode-input.ts';
import { runGuard } from './run-guard.ts';
import { scopeFor } from './scope-for.ts';

type Result<T> = T | { error: string };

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
    allowedExtra: ['installedByDefault'],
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
    allowedExtra: ['installedByDefault'],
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

export function createModePresetTools(deps: CreateAgentsToolsParams): ToolDefinition[] {
  return [
    tool('mode_presets_create', {
      group: 'agents',
      sideEffect: 'write',
      description:
        'Create an org mode preset. Like a local mode, it lists exact tool names, not packs and supports per-tool exposure overrides (direct|deferred); exposureDefault is agent-local only. Installing it into an agent stays a separate change on that agent. Writes immediately and is recorded in the org audit; built-in presets are immutable. Returns the created preset.',
      input: {
        type: 'object',
        properties: {
          id: { type: 'string', maxLength: 48 },
          name: { type: 'string', minLength: 1, maxLength: 80 },
          ...PRESET_MODE_PROPERTIES,
          installedByDefault: { type: 'boolean' },
        },
        required: ['id', 'name'],
        additionalProperties: false,
      },
      execute: (raw, ctx) => runGuard(async () => await createPreset(deps, raw, ctx)),
    }),
    tool('mode_presets_update', {
      group: 'agents',
      sideEffect: 'write',
      description:
        'Update an org mode preset by id. Only the passed fields change; tools null keeps every agent tool, tools [] removes all project tools, exposure replaces the per-tool overrides. Built-in presets only accept installedByDefault. Writes immediately and is recorded in the org audit. Agents that already installed the preset keep their copy. Returns the updated preset.',
      input: {
        type: 'object',
        properties: {
          id: { type: 'string', maxLength: 48 },
          name: { type: 'string', minLength: 1, maxLength: 80 },
          ...PRESET_MODE_PROPERTIES,
          installedByDefault: { type: 'boolean' },
        },
        required: ['id'],
        additionalProperties: false,
      },
      execute: (raw, ctx) => runGuard(async () => await updatePreset(deps, raw, ctx)),
    }),
    tool('mode_presets_delete', {
      group: 'agents',
      sideEffect: 'write',
      description:
        'Delete an org mode preset by id. Built-in presets cannot be deleted; agents that already installed the preset keep their copy. Writes immediately and is recorded in the org audit. Returns { removed: true }.',
      input: {
        type: 'object',
        properties: { id: { type: 'string', maxLength: 48 } },
        required: ['id'],
        additionalProperties: false,
      },
      execute: (raw, ctx) => runGuard(async () => await deletePreset(deps, raw, ctx)),
    }),
  ];
}
