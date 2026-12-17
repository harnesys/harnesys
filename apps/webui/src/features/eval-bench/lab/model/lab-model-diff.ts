import type { ModelDraftFields } from './lab-model-patch';

export function modelDraftText(draft: ModelDraftFields): string {
  const provider = draft.modelProvider.trim();
  const model = draft.modelModel.trim();
  if (provider.length === 0 && model.length === 0) {
    return 'Not set';
  }
  if (provider.length === 0 || model.length === 0) {
    return [provider, model].filter(Boolean).join(' / ');
  }
  return `${provider} / ${model}`;
}

export function effortDraftText(draft: ModelDraftFields): string {
  const effort = draft.modelEffort.trim();
  return effort.length > 0 ? effort : 'Provider default';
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

function normalizeNumberText(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return '';
  }
  const value = Number(trimmed);
  return Number.isFinite(value) ? String(value) : trimmed;
}

function normalizeJsonText(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return '';
  }
  try {
    return stableJson(JSON.parse(trimmed));
  } catch {
    return trimmed;
  }
}

const GENERATION_TEXT_FIELDS: ReadonlyArray<[keyof ModelDraftFields, string]> = [
  ['temperature', 'Temperature'],
  ['topP', 'Top P'],
  ['frequencyPenalty', 'Frequency penalty'],
  ['presencePenalty', 'Presence penalty'],
  ['seed', 'Seed'],
  ['maxTokens', 'Max tokens'],
  ['contextWindowTokens', 'Context window tokens'],
  ['streamIdleTimeoutMs', 'Stream idle timeout (ms)'],
  ['providerRetryAttempts', 'Provider retry attempts'],
];

export function generationDraftText(draft: ModelDraftFields): string {
  const parts: string[] = [];
  for (const [key, label] of GENERATION_TEXT_FIELDS) {
    const value = normalizeNumberText(draft[key]);
    if (value.length > 0) {
      parts.push(`${label}: ${value}`);
    }
  }
  const modelLimits = normalizeJsonText(draft.modelLimitsJson);
  if (modelLimits.length > 0 && modelLimits !== '{}') {
    parts.push(`Model limits: ${modelLimits}`);
  }
  const context = normalizeJsonText(draft.contextJson);
  if (context.length > 0 && context !== '{}') {
    parts.push(`Context: ${context}`);
  }
  return parts.length > 0 ? parts.join('; ') : 'Provider defaults';
}
