import {
  EVAL_MAX_COMMAND_ARGS,
  EVAL_MAX_COMMAND_TIMEOUT_MS,
  EVAL_MAX_JUDGE_RATIONALE_CHARS,
  type EvalCriterion,
  EvalCriterionSchema,
  EvalJsonSchemaSchema,
} from '@harnesys/contracts';
import type { EditableCriterion } from './suite-draft-types';

export interface CriterionBuildResult {
  criterion: EvalCriterion | null;
  errors: string[];
}

function parseOptionalNumber(
  raw: string,
  label: string,
  options: { min: number; exclusiveMin?: boolean; max?: number },
  errors: string[],
): number | undefined {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  const value = Number(trimmed);
  const minOk = options.exclusiveMin ? value > options.min : value >= options.min;
  const maxOk = options.max === undefined || value <= options.max;
  if (!Number.isFinite(value) || !minOk || !maxOk) {
    const lower = options.exclusiveMin ? `greater than ${options.min}` : `at least ${options.min}`;
    const range = options.max === undefined ? lower : `${lower} and at most ${options.max}`;
    errors.push(`${label} must be ${range}`);
    return undefined;
  }
  return value;
}

function parseOptionalInt(
  raw: string,
  label: string,
  options: { min: number; max?: number },
  errors: string[],
): number | undefined {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  if (!/^\d+$/.test(trimmed)) {
    errors.push(`${label} must be a whole number`);
    return undefined;
  }
  const value = Number(trimmed);
  const maxOk = options.max === undefined || value <= options.max;
  if (value < options.min || !maxOk) {
    const range =
      options.max === undefined
        ? `at least ${options.min}`
        : `between ${options.min} and ${options.max}`;
    errors.push(`${label} must be ${range}`);
    return undefined;
  }
  return value;
}

function baseOf(
  draft: EditableCriterion,
  label: string,
  errors: string[],
): { id: string; weight?: number; required: boolean } | null {
  const id = draft.id.trim();
  if (id.length === 0) {
    errors.push(`${label}: criterion id is required`);
    return null;
  }
  const weight = parseOptionalNumber(
    draft.weight,
    `${label}: weight`,
    { min: 0, exclusiveMin: true },
    errors,
  );
  return {
    id,
    required: draft.required,
    ...(weight === undefined ? {} : { weight }),
  };
}

function buildTextCriterion(
  kind: 'text_contains' | 'text_not_contains',
  base: { id: string; weight?: number; required: boolean },
  draft: EditableCriterion,
  label: string,
  errors: string[],
): EvalCriterion | null {
  if (draft.value.length === 0) {
    errors.push(`${label}: value is required`);
    return null;
  }
  return {
    ...base,
    kind,
    value: draft.value,
    caseSensitive: draft.caseSensitive,
  };
}

function buildFileCriterion(
  draft: EditableCriterion,
  base: { id: string; weight?: number; required: boolean },
  label: string,
  errors: string[],
): EvalCriterion | null {
  if (draft.kind === 'file_exists') {
    if (draft.path.trim().length === 0) {
      errors.push(`${label}: path is required`);
      return null;
    }
    return { ...base, kind: 'file_exists', path: draft.path.trim() };
  }
  if (draft.kind === 'file_changed') {
    return {
      ...base,
      kind: 'file_changed',
      ...(draft.path.trim().length > 0 ? { path: draft.path.trim() } : {}),
    };
  }
  if (draft.kind === 'file_contains') {
    if (draft.path.trim().length === 0 || draft.value.length === 0) {
      errors.push(`${label}: path and value are required`);
      return null;
    }
    return {
      ...base,
      kind: 'file_contains',
      path: draft.path.trim(),
      value: draft.value,
    };
  }
  if (draft.path.trim().length === 0 || draft.sha256.trim().length === 0) {
    errors.push(`${label}: path and sha256 are required`);
    return null;
  }
  return {
    ...base,
    kind: 'file_sha256',
    path: draft.path.trim(),
    sha256: draft.sha256.trim(),
  };
}

function buildCommandCriterion(
  draft: EditableCriterion,
  base: { id: string; weight?: number; required: boolean },
  label: string,
  errors: string[],
): EvalCriterion | null {
  const argv = draft.argv.filter((arg) => arg.length > 0);
  if (argv.length === 0) {
    errors.push(`${label}: argv needs at least one non-empty argument`);
    return null;
  }
  if (argv.length > EVAL_MAX_COMMAND_ARGS) {
    errors.push(`${label}: argv can have at most ${EVAL_MAX_COMMAND_ARGS} arguments`);
    return null;
  }
  const timeoutMs = parseOptionalInt(
    draft.timeoutMs,
    `${label}: timeoutMs`,
    { min: 1, max: EVAL_MAX_COMMAND_TIMEOUT_MS },
    errors,
  );
  if (timeoutMs === undefined) {
    if (draft.timeoutMs.trim().length === 0) {
      errors.push(`${label}: timeoutMs is required`);
    }
    return null;
  }
  return {
    ...base,
    kind: 'command',
    argv,
    timeoutMs,
    ...(draft.cwd.trim().length > 0 ? { cwd: draft.cwd.trim() } : {}),
  };
}

function buildLimitsCriterion(
  draft: EditableCriterion,
  base: { id: string; weight?: number; required: boolean },
  label: string,
  errors: string[],
): EvalCriterion | null {
  const maxSteps = parseOptionalInt(draft.maxSteps, `${label}: maxSteps`, { min: 1 }, errors);
  const maxToolErrors = parseOptionalInt(
    draft.maxToolErrors,
    `${label}: maxToolErrors`,
    { min: 0 },
    errors,
  );
  const maxWallTimeMs = parseOptionalInt(
    draft.maxWallTimeMs,
    `${label}: maxWallTimeMs`,
    { min: 1 },
    errors,
  );
  const maxInputTokens = parseOptionalInt(
    draft.maxInputTokens,
    `${label}: maxInputTokens`,
    { min: 1 },
    errors,
  );
  const maxOutputTokens = parseOptionalInt(
    draft.maxOutputTokens,
    `${label}: maxOutputTokens`,
    { min: 1 },
    errors,
  );
  const maxCostUsd = parseOptionalNumber(
    draft.maxCostUsd,
    `${label}: maxCostUsd`,
    { min: 0 },
    errors,
  );
  if (errors.length > 0) {
    return null;
  }
  return {
    ...base,
    kind: 'limits',
    ...(maxSteps === undefined ? {} : { maxSteps }),
    ...(maxToolErrors === undefined ? {} : { maxToolErrors }),
    ...(maxWallTimeMs === undefined ? {} : { maxWallTimeMs }),
    ...(maxInputTokens === undefined ? {} : { maxInputTokens }),
    ...(maxOutputTokens === undefined ? {} : { maxOutputTokens }),
    ...(maxCostUsd === undefined ? {} : { maxCostUsd }),
  };
}

function buildJsonCriterion(
  draft: EditableCriterion,
  base: { id: string; weight?: number; required: boolean },
  label: string,
  errors: string[],
): EvalCriterion | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(draft.jsonSchema);
  } catch {
    errors.push(`${label}: JSON schema must be valid JSON`);
    return null;
  }
  const result = EvalJsonSchemaSchema.safeParse(parsed);
  if (!result.success) {
    errors.push(
      `${label}: JSON schema is invalid (${result.error.issues[0]?.message ?? 'invalid'})`,
    );
    return null;
  }
  return { ...base, kind: 'final_json', schema: result.data };
}

function buildJudgeCriterion(
  draft: EditableCriterion,
  base: { id: string; weight?: number; required: boolean },
  label: string,
  errors: string[],
): EvalCriterion | null {
  const rubric = draft.rubric.trim();
  if (rubric.length === 0) {
    errors.push(`${label}: rubric is required`);
    return null;
  }
  if (rubric.length > EVAL_MAX_JUDGE_RATIONALE_CHARS) {
    errors.push(`${label}: rubric must be at most ${EVAL_MAX_JUDGE_RATIONALE_CHARS} characters`);
    return null;
  }
  const minScore = parseOptionalNumber(
    draft.minScore,
    `${label}: minScore`,
    { min: 0, max: 1 },
    errors,
  );
  if (errors.length > 0) {
    return null;
  }
  return {
    ...base,
    kind: 'judge',
    rubric,
    ...(minScore === undefined ? {} : { minScore }),
  };
}

export function buildEditableCriterion(
  draft: EditableCriterion,
  index: number,
): CriterionBuildResult {
  const label = `Criterion ${index + 1}`;
  const errors: string[] = [];
  const base = baseOf(draft, label, errors);
  if (!base) {
    return { criterion: null, errors };
  }
  let criterion: EvalCriterion | null = null;
  if (draft.kind === 'text_non_empty') {
    criterion = { ...base, kind: 'text_non_empty' };
  } else if (draft.kind === 'text_contains' || draft.kind === 'text_not_contains') {
    criterion = buildTextCriterion(draft.kind, base, draft, label, errors);
  } else if (draft.kind === 'text_equals') {
    if (draft.value.length === 0) {
      errors.push(`${label}: value is required`);
    } else {
      criterion = { ...base, kind: 'text_equals', value: draft.value, trim: draft.trim };
    }
  } else if (draft.kind === 'final_json') {
    criterion = buildJsonCriterion(draft, base, label, errors);
  } else if (
    draft.kind === 'file_exists' ||
    draft.kind === 'file_contains' ||
    draft.kind === 'file_sha256' ||
    draft.kind === 'file_changed'
  ) {
    criterion = buildFileCriterion(draft, base, label, errors);
  } else if (draft.kind === 'command') {
    criterion = buildCommandCriterion(draft, base, label, errors);
  } else if (draft.kind === 'limits') {
    criterion = buildLimitsCriterion(draft, base, label, errors);
  } else {
    criterion = buildJudgeCriterion(draft, base, label, errors);
  }
  if (errors.length > 0 || !criterion) {
    return { criterion: null, errors };
  }
  const parsed = EvalCriterionSchema.safeParse(criterion);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    errors.push(
      `${label}: ${issue?.path.join('.') || 'criterion'}: ${issue?.message ?? 'invalid'}`,
    );
    return { criterion: null, errors };
  }
  return { criterion: parsed.data, errors: [] };
}
