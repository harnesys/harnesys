import type { EvalModelGeneration, EvalModelRef } from '../../model/eval-model';

export interface ModelDraftFields {
  modelProvider: string;
  modelModel: string;
  modelEffort: string;
  temperature: string;
  topP: string;
  frequencyPenalty: string;
  presencePenalty: string;
  seed: string;
  maxTokens: string;
  contextWindowTokens: string;
  streamIdleTimeoutMs: string;
  providerRetryAttempts: string;
  modelLimitsJson: string;
  contextJson: string;
}

export type ModelDraftKey = keyof ModelDraftFields;

export interface ModelPatchResult {
  model: EvalModelRef | undefined;
  error: string | null;
}

interface NumberFieldSpec {
  draftKey: ModelDraftKey;
  generationKey: keyof EvalModelGeneration;
  label: string;
  integer: boolean;
  min?: number;
  max?: number;
}

const NUMBER_FIELDS: readonly NumberFieldSpec[] = [
  {
    draftKey: 'temperature',
    generationKey: 'temperature',
    label: 'Temperature',
    integer: false,
    min: 0,
    max: 2,
  },
  { draftKey: 'topP', generationKey: 'topP', label: 'Top P', integer: false, min: 0, max: 1 },
  {
    draftKey: 'frequencyPenalty',
    generationKey: 'frequencyPenalty',
    label: 'Frequency penalty',
    integer: false,
    min: -2,
    max: 2,
  },
  {
    draftKey: 'presencePenalty',
    generationKey: 'presencePenalty',
    label: 'Presence penalty',
    integer: false,
    min: -2,
    max: 2,
  },
  { draftKey: 'seed', generationKey: 'seed', label: 'Seed', integer: true },
  { draftKey: 'maxTokens', generationKey: 'maxTokens', label: 'Max tokens', integer: true, min: 1 },
  {
    draftKey: 'contextWindowTokens',
    generationKey: 'contextWindowTokens',
    label: 'Context window tokens',
    integer: true,
    min: 1,
  },
  {
    draftKey: 'streamIdleTimeoutMs',
    generationKey: 'streamIdleTimeoutMs',
    label: 'Stream idle timeout (ms)',
    integer: true,
    min: 1,
  },
  {
    draftKey: 'providerRetryAttempts',
    generationKey: 'providerRetryAttempts',
    label: 'Provider retry attempts',
    integer: true,
    min: 1,
  },
];

function stringFromNumber(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
}

function stringFromJson(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'object' && Object.keys(value).length === 0) {
    return '';
  }
  return JSON.stringify(value, null, 2);
}

function generationDraftOf(generation: EvalModelGeneration | undefined): Partial<ModelDraftFields> {
  return {
    temperature: stringFromNumber(generation?.temperature),
    topP: stringFromNumber(generation?.topP),
    frequencyPenalty: stringFromNumber(generation?.frequencyPenalty),
    presencePenalty: stringFromNumber(generation?.presencePenalty),
    seed: stringFromNumber(generation?.seed),
    maxTokens: stringFromNumber(generation?.maxTokens),
    contextWindowTokens: stringFromNumber(generation?.contextWindowTokens),
    streamIdleTimeoutMs: stringFromNumber(generation?.streamIdleTimeoutMs),
    providerRetryAttempts: stringFromNumber(generation?.providerRetryAttempts),
    modelLimitsJson: stringFromJson(generation?.modelLimits),
    contextJson: stringFromJson(generation?.context),
  };
}

export function modelDraftFromRef(model: EvalModelRef | null): ModelDraftFields {
  const generationDraft = generationDraftOf(model?.generation);
  return {
    modelProvider: model?.provider ?? '',
    modelModel: model?.model ?? '',
    modelEffort: model?.effort ?? '',
    temperature: generationDraft.temperature ?? '',
    topP: generationDraft.topP ?? '',
    frequencyPenalty: generationDraft.frequencyPenalty ?? '',
    presencePenalty: generationDraft.presencePenalty ?? '',
    seed: generationDraft.seed ?? '',
    maxTokens: generationDraft.maxTokens ?? '',
    contextWindowTokens: generationDraft.contextWindowTokens ?? '',
    streamIdleTimeoutMs: generationDraft.streamIdleTimeoutMs ?? '',
    providerRetryAttempts: generationDraft.providerRetryAttempts ?? '',
    modelLimitsJson: generationDraft.modelLimitsJson ?? '',
    contextJson: generationDraft.contextJson ?? '',
  };
}

function parseNumberField(
  raw: string,
  spec: NumberFieldSpec,
): { value: number | undefined; error: string | null } {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { value: undefined, error: null };
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value)) {
    return { value: undefined, error: `${spec.label} must be a number` };
  }
  if (spec.integer && !Number.isInteger(value)) {
    return { value: undefined, error: `${spec.label} must be a whole number` };
  }
  if (spec.min !== undefined && value < spec.min) {
    return { value: undefined, error: `${spec.label} must be at least ${spec.min}` };
  }
  if (spec.max !== undefined && value > spec.max) {
    return { value: undefined, error: `${spec.label} must be at most ${spec.max}` };
  }
  return { value, error: null };
}

function parseJsonObject(
  raw: string,
  label: string,
): { value: Record<string, unknown> | undefined; error: string | null } {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { value: undefined, error: null };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { value: undefined, error: `${label} must be valid JSON` };
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { value: undefined, error: `${label} must be a JSON object` };
  }
  const record = parsed as Record<string, unknown>;
  return { value: Object.keys(record).length > 0 ? record : undefined, error: null };
}

const MODEL_LIMIT_KEYS = new Set(['rpm', 'rpd', 'tpm', 'tpd']);
const CONTEXT_KEYS = new Set([
  'usageAnchor',
  'lengthCutContinuations',
  'spawnResultHeadChars',
  'spawnResultTailChars',
]);

function validateModelLimits(value: Record<string, unknown>): string | null {
  for (const [key, item] of Object.entries(value)) {
    if (!MODEL_LIMIT_KEYS.has(key)) {
      return `Model limits contains unsupported field "${key}"`;
    }
    if (typeof item !== 'number' || !Number.isInteger(item) || item <= 0) {
      return `Model limits.${key} must be a positive whole number`;
    }
  }
  return null;
}

function validateContextSettings(value: Record<string, unknown>): string | null {
  for (const [key, item] of Object.entries(value)) {
    if (!CONTEXT_KEYS.has(key)) {
      return `Context settings contains unsupported field "${key}"`;
    }
    if (key === 'usageAnchor') {
      if (typeof item !== 'boolean') {
        return 'Context settings.usageAnchor must be true or false';
      }
      continue;
    }
    if (typeof item !== 'number' || !Number.isInteger(item) || item < 0) {
      return `Context settings.${key} must be a non-negative whole number`;
    }
  }
  return null;
}

function parseGenerationDraft(draft: ModelDraftFields): {
  generation: EvalModelGeneration | undefined;
  error: string | null;
} {
  const generation: EvalModelGeneration = {};
  for (const spec of NUMBER_FIELDS) {
    const result = parseNumberField(draft[spec.draftKey], spec);
    if (result.error) {
      return { generation: undefined, error: result.error };
    }
    if (result.value !== undefined) {
      (generation as Record<string, unknown>)[spec.generationKey] = result.value;
    }
  }
  const modelLimits = parseJsonObject(draft.modelLimitsJson, 'Model limits');
  if (modelLimits.error) {
    return { generation: undefined, error: modelLimits.error };
  }
  if (modelLimits.value) {
    const limitsError = validateModelLimits(modelLimits.value);
    if (limitsError) {
      return { generation: undefined, error: limitsError };
    }
    generation.modelLimits = modelLimits.value;
  }
  const context = parseJsonObject(draft.contextJson, 'Context settings');
  if (context.error) {
    return { generation: undefined, error: context.error };
  }
  if (context.value) {
    const contextError = validateContextSettings(context.value);
    if (contextError) {
      return { generation: undefined, error: contextError };
    }
    generation.context = context.value;
  }
  return {
    generation: Object.keys(generation).length > 0 ? generation : undefined,
    error: null,
  };
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      const item = record[key];
      if (item !== undefined) {
        out[key] = canonicalize(item);
      }
    }
    return out;
  }
  return value;
}

function stableJson(value: unknown): string {
  return JSON.stringify(canonicalize(value ?? {}));
}

function sameGeneration(
  left: EvalModelGeneration | undefined,
  right: EvalModelGeneration | undefined,
): boolean {
  return stableJson(left ?? {}) === stableJson(right ?? {});
}

export function buildModelPatch(
  base: EvalModelRef | null,
  draft: ModelDraftFields,
): ModelPatchResult {
  const provider = draft.modelProvider.trim();
  const model = draft.modelModel.trim();
  const effort = draft.modelEffort.trim();
  const parsed = parseGenerationDraft(draft);
  if (parsed.error) {
    return { model: undefined, error: parsed.error };
  }
  if (provider.length === 0 || model.length === 0) {
    if (provider.length > 0 || model.length > 0) {
      return { model: undefined, error: 'Select both a provider and a model' };
    }
    if (parsed.generation !== undefined) {
      return {
        model: undefined,
        error: 'Select a model before overriding generation settings',
      };
    }
    return { model: undefined, error: null };
  }
  const next: EvalModelRef = {
    provider,
    model,
    ...(effort.length > 0 ? { effort } : {}),
    ...(parsed.generation ? { generation: parsed.generation } : {}),
  };
  if (base) {
    const sameModel = base.provider === provider && base.model === model;
    const sameEffort = (base.effort ?? '') === effort;
    if (sameModel && sameEffort && sameGeneration(base.generation, parsed.generation)) {
      return { model: undefined, error: null };
    }
  }
  return { model: next, error: null };
}
