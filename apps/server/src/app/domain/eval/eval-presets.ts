import {
  EVAL_BUNDLED_PRESET_VERSION,
  EvalPresetKeySchema,
  type EvalPresetView,
  EvalPresetViewSchema,
  type EvalSuiteDefinition,
} from '@harnesys/contracts';
import {
  BUILTIN_EVAL_PRESET_DEFINITIONS,
  type EvalBuiltinPresetDefinition,
} from './builtin-preset-definitions.ts';
import { EvalLabValidation, EvalPresetNotFound } from './eval-lab.error.ts';
import { assertEvalSuiteDefinitionValid, evalSuiteHash } from './eval-suite.ts';

export type { EvalBuiltinPresetDefinition } from './builtin-preset-definitions.ts';

function requiresJudge(definition: EvalSuiteDefinition): boolean {
  return definition.cases.some((item) =>
    item.criteria.some((criterion) => criterion.kind === 'judge'),
  );
}

function requiresCommands(definition: EvalSuiteDefinition): boolean {
  return definition.cases.some((item) =>
    item.criteria.some((criterion) => criterion.kind === 'command'),
  );
}

function freezeValue<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  Object.freeze(value);
  for (const key of Object.keys(value)) {
    freezeValue((value as Record<string, unknown>)[key]);
  }
  return value;
}

function buildPreset(entry: EvalBuiltinPresetDefinition): EvalPresetView {
  const key = EvalPresetKeySchema.safeParse(entry.key);
  if (!key.success) {
    throw new EvalLabValidation('preset_key_invalid', {
      presetKey: entry.key,
      issues: key.error.issues,
    });
  }
  const definition = assertEvalSuiteDefinitionValid(entry.definition);
  const hash = evalSuiteHash(definition);
  const view = EvalPresetViewSchema.parse({
    key: entry.key,
    name: definition.name,
    version: EVAL_BUNDLED_PRESET_VERSION,
    description: definition.description,
    caseCount: definition.cases.length,
    defaultRepeats: definition.defaultRepeats,
    tags: definition.tags,
    requiresJudge: requiresJudge(definition),
    requiresCommands: requiresCommands(definition),
    source: 'bundled',
    readOnly: true,
    hash,
    definition,
  });
  return freezeValue(view);
}

const bundledPresets: readonly EvalPresetView[] = freezeValue(
  BUILTIN_EVAL_PRESET_DEFINITIONS.map((entry) => buildPreset(entry)),
);
const registry = new Map<string, EvalPresetView>();
for (const preset of bundledPresets) {
  if (registry.has(preset.key)) {
    throw new EvalLabValidation('preset_duplicate_key', { presetKey: preset.key });
  }
  registry.set(preset.key, preset);
}

export function listBundledEvalPresets(): readonly EvalPresetView[] {
  return bundledPresets;
}

export function getBundledEvalPreset(presetKey: string): EvalPresetView | null {
  return registry.get(presetKey) ?? null;
}

export function requireBundledEvalPreset(presetKey: string): EvalPresetView {
  const preset = getBundledEvalPreset(presetKey);
  if (preset === null) {
    throw new EvalPresetNotFound(presetKey);
  }
  return preset;
}

export function resolveBundledEvalPreset(presetKey: string, version?: number): EvalPresetView {
  const preset = requireBundledEvalPreset(presetKey);
  if (version !== undefined && version !== preset.version) {
    throw new EvalLabValidation('preset_version_mismatch', {
      presetKey,
      requestedVersion: version,
      currentVersion: preset.version,
    });
  }
  return preset;
}
