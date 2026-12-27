import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  EvalLabForkPresetInput,
  EvalLabGetPresetInput,
  EvalLabListPresetsInput,
  EvalLabToolsPort,
} from '../../ports/eval-lab-tools.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import {
  descriptionOf,
  evalActionSideEffect,
  hasAction,
  invalidActionError,
  requireField,
} from './create-eval-lab-tool-shared.ts';
import { runToolGuard } from './manager-tool-guard.ts';

export const EVAL_PRESET_ACTIONS = ['list', 'get', 'fork'] as const;
export const EVAL_PRESET_READ_ACTIONS = ['list', 'get'] as const;
export type EvalPresetAction = (typeof EVAL_PRESET_ACTIONS)[number];

interface EvalPresetToolInput {
  action?: unknown;
  tag?: string;
  presetKey?: string;
  name?: string;
}

async function executePresetList(
  evalLab: EvalLabToolsPort,
  scope: CapabilityScope,
  input: EvalPresetToolInput,
): Promise<unknown> {
  const listInput = input as EvalLabListPresetsInput;
  return await evalLab.listPresets(scope, {
    ...(listInput.tag === undefined ? {} : { tag: listInput.tag }),
  });
}

async function executePresetGet(
  evalLab: EvalLabToolsPort,
  scope: CapabilityScope,
  input: EvalPresetToolInput,
): Promise<unknown> {
  const presetKey = requireField(
    input as Record<string, unknown>,
    'presetKey',
    'eval_preset action "get"',
  );
  if (typeof presetKey !== 'string') {
    return presetKey;
  }
  return await evalLab.getPreset(scope, { presetKey } satisfies EvalLabGetPresetInput);
}

async function executePresetFork(
  evalLab: EvalLabToolsPort,
  scope: CapabilityScope,
  input: EvalPresetToolInput,
): Promise<unknown> {
  const presetKey = requireField(
    input as Record<string, unknown>,
    'presetKey',
    'eval_preset action "fork"',
  );
  if (typeof presetKey !== 'string') {
    return presetKey;
  }
  const name = requireField(input as Record<string, unknown>, 'name', 'eval_preset action "fork"');
  if (typeof name !== 'string') {
    return name;
  }
  return await evalLab.forkPreset(scope, { presetKey, name } satisfies EvalLabForkPresetInput);
}

async function executePreset(
  evalLab: EvalLabToolsPort,
  scope: CapabilityScope,
  raw: unknown,
): Promise<unknown> {
  const input = (raw ?? {}) as EvalPresetToolInput;
  const action = input.action;
  if (!hasAction(EVAL_PRESET_ACTIONS, action)) {
    throw new Error(
      invalidActionError(
        EVAL_PRESET_ACTIONS,
        action,
        'Use action "list" to list presets, "get" with presetKey to read one, or "fork" with presetKey and name to create an editable suite.',
      ),
    );
  }
  if (action === 'list') {
    return await executePresetList(evalLab, scope, input);
  }
  if (action === 'get') {
    return await executePresetGet(evalLab, scope, input);
  }
  return await executePresetFork(evalLab, scope, input);
}

export function createEvalLabPresetTools(
  evalLab: EvalLabToolsPort,
  resolveScope: () => CapabilityScope,
): ToolDefinition[] {
  const scope = resolveScope;
  return [
    tool('eval_preset', {
      ...evalActionSideEffect(EVAL_PRESET_READ_ACTIONS),
      group: 'manager',
      description: descriptionOf('eval_preset'),
      input: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...EVAL_PRESET_ACTIONS],
            description:
              'list = list built-in presets (read, optional tag); get = read one preset by presetKey (read); fork = fork a preset into a custom suite by presetKey and name (write).',
          },
          tag: { type: 'string', description: 'list: filter presets by tag.' },
          presetKey: {
            type: 'string',
            description: 'get/fork: preset key from eval_preset action "list".',
          },
          name: {
            type: 'string',
            description: 'fork: name of the new custom suite.',
          },
        },
        required: ['action'],
      },
      execute: (raw) => runToolGuard(async () => await executePreset(evalLab, scope(), raw)),
    }),
  ];
}
