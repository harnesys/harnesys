import {
  EVAL_MAX_MEMORY_KEY_CHARS,
  EVAL_MAX_MEMORY_TEXT_CHARS,
  type EvalCriterion,
} from '@harnesys/contracts';
import { type CriterionBase, parseOptionalInt } from './suite-draft-criterion-input';
import type { EditableCriterion } from './suite-draft-types';

function parseMemoryScope(
  draft: EditableCriterion,
  label: string,
  errors: string[],
): 'session' | 'long' | undefined {
  if (draft.memoryScope === '') {
    return undefined;
  }
  if (draft.memoryScope === 'session' || draft.memoryScope === 'long') {
    return draft.memoryScope;
  }
  errors.push(`${label}: memory scope must be session or long`);
  return undefined;
}

function parseMemoryKey(
  draft: EditableCriterion,
  label: string,
  errors: string[],
): string | undefined {
  const key = draft.memoryKey.trim();
  if (key.length === 0) {
    return undefined;
  }
  if (key.length > EVAL_MAX_MEMORY_KEY_CHARS) {
    errors.push(`${label}: memory key must be at most ${EVAL_MAX_MEMORY_KEY_CHARS} characters`);
    return undefined;
  }
  return key;
}

function buildMemorySelectorCriterion(
  kind: 'memory_has' | 'memory_absent',
  base: CriterionBase,
  draft: EditableCriterion,
  label: string,
  errors: string[],
): EvalCriterion | null {
  const key = parseMemoryKey(draft, label, errors);
  const textContains = draft.memoryTextContains;
  if (textContains.length > EVAL_MAX_MEMORY_TEXT_CHARS) {
    errors.push(
      `${label}: memory text contains must be at most ${EVAL_MAX_MEMORY_TEXT_CHARS} characters`,
    );
  }
  if (key === undefined && textContains.length === 0) {
    errors.push(`${label}: provide a memory key or text contains value`);
    return null;
  }
  const scope = parseMemoryScope(draft, label, errors);
  if (kind === 'memory_has') {
    const atLeast = parseOptionalInt(draft.memoryAtLeast, `${label}: atLeast`, { min: 1 }, errors);
    if (errors.length > 0) {
      return null;
    }
    return {
      ...base,
      kind: 'memory_has',
      ...(key === undefined ? {} : { key }),
      ...(textContains.length === 0 ? {} : { textContains }),
      ...(scope === undefined ? {} : { scope }),
      ...(atLeast === undefined ? {} : { atLeast }),
    };
  }
  if (errors.length > 0) {
    return null;
  }
  return {
    ...base,
    kind: 'memory_absent',
    ...(key === undefined ? {} : { key }),
    ...(textContains.length === 0 ? {} : { textContains }),
    ...(scope === undefined ? {} : { scope }),
  };
}

function buildMemoryCountCriterion(
  base: CriterionBase,
  draft: EditableCriterion,
  label: string,
  errors: string[],
): EvalCriterion | null {
  const key = parseMemoryKey(draft, label, errors);
  const scope = parseMemoryScope(draft, label, errors);
  const value = parseOptionalInt(
    draft.memoryCountValue,
    `${label}: count value`,
    { min: 0 },
    errors,
  );
  if (draft.memoryCountValue.trim().length === 0) {
    errors.push(`${label}: count value is required`);
  }
  if (value === undefined || errors.length > 0) {
    return null;
  }
  const op = draft.memoryOp;
  if (op !== 'eq' && op !== 'gte' && op !== 'lte') {
    errors.push(`${label}: count op must be eq, gte or lte`);
    return null;
  }
  return {
    ...base,
    kind: 'memory_count',
    ...(key === undefined ? {} : { key }),
    ...(scope === undefined ? {} : { scope }),
    op,
    value,
  };
}

export function buildMemoryCriterion(
  kind: 'memory_has' | 'memory_absent' | 'memory_count',
  base: CriterionBase,
  draft: EditableCriterion,
  label: string,
  errors: string[],
): EvalCriterion | null {
  if (kind === 'memory_count') {
    return buildMemoryCountCriterion(base, draft, label, errors);
  }
  return buildMemorySelectorCriterion(kind, base, draft, label, errors);
}
