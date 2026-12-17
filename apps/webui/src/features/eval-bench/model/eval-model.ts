import {
  type AgentPrimaryModel,
  type AgentPublic,
  EVAL_EXTERNAL_OPTION_MAX_CHARS,
  type EvalParticipantTarget,
  type EvalVariantPatch,
  type EvalVariantView,
} from '@harnesys/contracts';

export interface EvalModelGeneration {
  temperature?: number;
  topP?: number;
  frequencyPenalty?: number;
  presencePenalty?: number;
  seed?: number;
  maxTokens?: number;
  contextWindowTokens?: number;
  streamIdleTimeoutMs?: number;
  providerRetryAttempts?: number;
  modelLimits?: Record<string, unknown>;
  context?: Record<string, unknown>;
}

export interface EvalModelRef {
  provider: string;
  model: string;
  effort?: string;
  generation?: EvalModelGeneration;
}

export interface ExternalTargetValues {
  model: string;
  effort: string;
  variant: string;
}

export type ExternalRunnerKind = 'codex' | 'opencode' | 'other';

const NUMERIC_GENERATION_KEYS = [
  'temperature',
  'topP',
  'frequencyPenalty',
  'presencePenalty',
  'seed',
  'maxTokens',
  'contextWindowTokens',
  'streamIdleTimeoutMs',
  'providerRetryAttempts',
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readString(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function parseGeneration(value: unknown): EvalModelGeneration | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const generation: EvalModelGeneration = {};
  let wrote = false;
  for (const key of NUMERIC_GENERATION_KEYS) {
    const field = value[key];
    if (typeof field === 'number' && Number.isFinite(field)) {
      generation[key] = field;
      wrote = true;
    }
  }
  if (isRecord(value.modelLimits)) {
    generation.modelLimits = { ...value.modelLimits };
    wrote = true;
  }
  if (isRecord(value.context)) {
    generation.context = { ...value.context };
    wrote = true;
  }
  return wrote ? generation : undefined;
}

export function parseModelRef(value: unknown): EvalModelRef | null {
  if (!isRecord(value)) {
    return null;
  }
  const provider = readString(value, 'provider');
  const model = readString(value, 'model');
  if (!provider || !model) {
    return null;
  }
  const effort = readString(value, 'effort');
  const generation = parseGeneration(value.generation);
  return {
    provider,
    model,
    ...(effort === undefined ? {} : { effort }),
    ...(generation === undefined ? {} : { generation }),
  };
}

export function readPatchModel(patch: EvalVariantPatch | null | undefined): EvalModelRef | null {
  if (!patch || typeof patch !== 'object' || !('model' in patch)) {
    return null;
  }
  return parseModelRef(Reflect.get(patch, 'model'));
}

export function modelRefFromConfig(
  config: Record<string, unknown> | undefined,
): EvalModelRef | null {
  if (!isRecord(config)) {
    return null;
  }
  const graph = config.graphJson;
  if (!isRecord(graph)) {
    return null;
  }
  const primary = graph.primary;
  if (typeof primary !== 'string' || primary.length === 0) {
    return null;
  }
  const nodes = graph.nodes;
  if (!isRecord(nodes)) {
    return null;
  }
  const node = nodes[primary];
  if (!isRecord(node)) {
    return null;
  }
  return parseModelRef(node.model);
}

function modelRefFromPrimary(primary: AgentPrimaryModel | null): EvalModelRef | null {
  if (!primary) {
    return null;
  }
  return {
    provider: primary.provider,
    model: primary.model,
    ...(primary.effort === undefined ? {} : { effort: primary.effort }),
  };
}

export function agentModelRef(agent: AgentPublic): EvalModelRef | null {
  return modelRefFromConfig(agent.config) ?? modelRefFromPrimary(agent.primaryModel);
}

export function variantModelRef(variant: EvalVariantView): EvalModelRef | null {
  return modelRefFromConfig(variant.snapshot.config) ?? readPatchModel(variant.patch);
}

export function modelRefText(model: EvalModelRef | null | undefined): string {
  if (!model) {
    return 'Not set';
  }
  const base = `${model.provider} / ${model.model}`;
  return model.effort ? `${base} · ${model.effort}` : base;
}

export function variantModelText(variant: EvalVariantView): string {
  return modelRefText(variantModelRef(variant));
}

export function primaryModelText(primary: AgentPrimaryModel | null | undefined): string {
  return modelRefText(modelRefFromPrimary(primary ?? null));
}

export function attachPatchModel(patch: EvalVariantPatch, model: EvalModelRef): EvalVariantPatch {
  return { ...patch, model } as EvalVariantPatch;
}

export function runnerKind(runnerId: string): ExternalRunnerKind {
  if (runnerId === 'codex') {
    return 'codex';
  }
  if (runnerId === 'opencode') {
    return 'opencode';
  }
  return 'other';
}

export function emptyExternalTargetValues(): ExternalTargetValues {
  return { model: '', effort: '', variant: '' };
}

function trimExternalValues(values: ExternalTargetValues): ExternalTargetValues {
  return {
    model: values.model.trim(),
    effort: values.effort.trim(),
    variant: values.variant.trim(),
  };
}

export function externalTargetValues(target: EvalParticipantTarget): ExternalTargetValues {
  if (target.kind !== 'external') {
    return emptyExternalTargetValues();
  }
  return {
    model: target.model ?? '',
    effort: target.effort ?? '',
    variant: target.variant ?? '',
  };
}

const EXTERNAL_MODEL_PATTERN = /^[A-Za-z0-9._/@:#~+,-]+$/;
const EXTERNAL_EFFORT_PATTERN = /^[A-Za-z0-9._/-]+$/;
const EXTERNAL_VARIANT_PATTERN = /^[A-Za-z0-9._/@:-]+$/;

function checkOption(value: string, label: string, pattern: RegExp, errors: string[]): void {
  if (value.length === 0) {
    return;
  }
  if (value.length > EVAL_EXTERNAL_OPTION_MAX_CHARS) {
    errors.push(`${label} must be at most ${EVAL_EXTERNAL_OPTION_MAX_CHARS} characters`);
    return;
  }
  if (!pattern.test(value)) {
    errors.push(`${label} contains unsupported characters`);
  }
}

export function externalTargetValidationErrors(
  runnerId: string,
  raw: ExternalTargetValues,
): string[] {
  const values = trimExternalValues(raw);
  const kind = runnerKind(runnerId);
  const errors: string[] = [];
  checkOption(values.model, 'Model', EXTERNAL_MODEL_PATTERN, errors);
  if (
    values.model.length > 0 &&
    errors.length === 0 &&
    kind === 'opencode' &&
    !values.model.includes('/')
  ) {
    errors.push('OpenCode model must use provider/model form (e.g. anthropic/claude-sonnet-4)');
  }
  if (kind === 'codex' || kind === 'other') {
    checkOption(values.effort, 'Effort', EXTERNAL_EFFORT_PATTERN, errors);
  }
  if (kind === 'opencode' || kind === 'other') {
    checkOption(values.variant, 'Variant', EXTERNAL_VARIANT_PATTERN, errors);
  }
  if (kind === 'opencode' && values.effort.length > 0) {
    checkOption(values.effort, 'Effort', EXTERNAL_EFFORT_PATTERN, errors);
  }
  if (kind === 'codex' && values.variant.length > 0) {
    checkOption(values.variant, 'Variant', EXTERNAL_VARIANT_PATTERN, errors);
  }
  return errors;
}

export function buildExternalTarget(
  runnerId: string,
  raw: ExternalTargetValues,
): EvalParticipantTarget {
  const values = trimExternalValues(raw);
  const kind = runnerKind(runnerId);
  const extra: Record<string, string> = {};
  if (values.model.length > 0) {
    extra.model = values.model;
  }
  if (kind === 'codex' && values.effort.length > 0) {
    extra.effort = values.effort;
  }
  if (kind === 'opencode' && values.variant.length > 0) {
    extra.variant = values.variant;
  }
  if (kind === 'other') {
    if (values.effort.length > 0) {
      extra.effort = values.effort;
    }
    if (values.variant.length > 0) {
      extra.variant = values.variant;
    }
  }
  return { kind: 'external', runnerId, ...extra } as EvalParticipantTarget;
}

export function externalTargetSummary(target: EvalParticipantTarget): string | null {
  if (target.kind !== 'external') {
    return null;
  }
  const values = externalTargetValues(target);
  const parts: string[] = [];
  if (values.model.length > 0) {
    parts.push(`Model ${values.model}`);
  }
  if (values.effort.length > 0) {
    parts.push(`effort ${values.effort}`);
  }
  if (values.variant.length > 0) {
    parts.push(`variant ${values.variant}`);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}
