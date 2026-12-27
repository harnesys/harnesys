import type { EvalCriterion, EvalJsonValue } from '@harnesys/contracts';
import type { EvalArtifactManifestFile } from '../../domain/eval/eval-artifact.port.ts';
import type { EvalGradeContext, EvalGraderResult } from '../../domain/eval/eval-grader.port.ts';
import { EVAL_MAX_WORKSPACE_COPY_BYTES } from '../../domain/eval/eval-lab-policy.ts';
import {
  readTextFileBounded,
  resolveWorkspaceFileSafe,
  scanWorkspaceFiles,
  sha256Hex,
} from './eval-workspace-files.ts';
import { validateEvalJsonSchema } from './local-eval-json-schema.ts';
import { evaluateMemoryCriterion } from './local-eval-memory-criteria.ts';

export const EVAL_CHECKER_GRADER_ID = 'local-checker';
export const EVAL_CHECKER_VERSION = 'checker-v1';

export function checkerResultOf(
  criterion: EvalCriterion,
  passed: boolean | null,
  rationale: string,
  evidence: EvalJsonValue,
): EvalGraderResult {
  let score: number | null = null;
  let confidence: number | null = null;
  if (passed !== null) {
    score = passed ? 1 : 0;
    confidence = 1;
  }
  return {
    criterionKey: criterion.id,
    graderKind: 'checker',
    graderId: EVAL_CHECKER_GRADER_ID,
    graderVersion: EVAL_CHECKER_VERSION,
    passed,
    score,
    confidence,
    rationale: rationale.slice(0, 4000),
    evidence,
    provenance: { kind: 'checker', criterionKind: criterion.kind },
  };
}

function missingFinalText(criterion: EvalCriterion): EvalGraderResult {
  return checkerResultOf(criterion, false, 'final_text_missing', {
    reason: 'final_text_missing',
  });
}

function textNonEmptyResult(
  criterion: Extract<EvalCriterion, { kind: 'text_non_empty' }>,
  finalText: string | null,
): EvalGraderResult {
  if (finalText === null) {
    return missingFinalText(criterion);
  }
  const passed = finalText.trim().length > 0;
  return checkerResultOf(criterion, passed, passed ? 'text_non_empty' : 'text_empty', { passed });
}

function textContainsResult(
  criterion: Extract<EvalCriterion, { kind: 'text_contains' | 'text_not_contains' }>,
  finalText: string | null,
): EvalGraderResult {
  if (finalText === null) {
    return missingFinalText(criterion);
  }
  const caseSensitive = criterion.caseSensitive ?? false;
  const haystack = caseSensitive ? finalText : finalText.toLowerCase();
  const needle = caseSensitive ? criterion.value : criterion.value.toLowerCase();
  const contains = haystack.includes(needle);
  const positive = criterion.kind === 'text_contains';
  const passed = positive ? contains : !contains;
  let rationale: string;
  if (positive) {
    rationale = contains ? 'text_contained' : 'text_missing_expected';
  } else {
    rationale = contains ? 'text_contains_forbidden' : 'text_does_not_contain';
  }
  return checkerResultOf(criterion, passed, rationale, {
    caseSensitive,
    contains,
    expectedPresent: positive,
  });
}

function textEqualsResult(
  criterion: Extract<EvalCriterion, { kind: 'text_equals' }>,
  finalText: string | null,
): EvalGraderResult {
  if (finalText === null) {
    return missingFinalText(criterion);
  }
  const trim = criterion.trim === true;
  const actual = trim ? finalText.trim() : finalText;
  const expected = trim ? criterion.value.trim() : criterion.value;
  const passed = actual === expected;
  return checkerResultOf(criterion, passed, passed ? 'text_equals' : 'text_differs', {
    trim,
    passed,
  });
}

function textResult(criterion: EvalCriterion, finalText: string | null): EvalGraderResult | null {
  if (criterion.kind === 'text_non_empty') {
    return textNonEmptyResult(criterion, finalText);
  }
  if (criterion.kind === 'text_contains' || criterion.kind === 'text_not_contains') {
    return textContainsResult(criterion, finalText);
  }
  if (criterion.kind === 'text_equals') {
    return textEqualsResult(criterion, finalText);
  }
  return null;
}

function finalJsonResult(
  criterion: Extract<EvalCriterion, { kind: 'final_json' }>,
  finalText: string | null,
): EvalGraderResult {
  if (finalText === null) {
    return missingFinalText(criterion);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(finalText);
  } catch {
    return checkerResultOf(criterion, false, 'final_json_parse_failed', { parse: false });
  }
  const errors = validateEvalJsonSchema(parsed as EvalJsonValue, criterion.schema);
  const passed = errors.length === 0;
  return checkerResultOf(
    criterion,
    passed,
    passed ? 'final_json_valid' : 'final_json_schema_mismatch',
    {
      parse: true,
      valid: passed,
      errors: errors.map((error) => ({ path: error.path, message: error.message })),
    },
  );
}

function changedByPath(
  initialMap: ReadonlyMap<string, EvalArtifactManifestFile>,
  currentMap: ReadonlyMap<string, EvalArtifactManifestFile>,
  path: string,
): boolean {
  const initial = initialMap.get(path);
  const current = currentMap.get(path);
  if (initial === undefined) {
    return current !== undefined;
  }
  return current === undefined || current.sha256 !== initial.sha256;
}

function anyChanged(
  initialMap: ReadonlyMap<string, EvalArtifactManifestFile>,
  currentMap: ReadonlyMap<string, EvalArtifactManifestFile>,
): boolean {
  for (const [path, initial] of initialMap) {
    const current = currentMap.get(path);
    if (current === undefined || current.sha256 !== initial.sha256) {
      return true;
    }
  }
  for (const path of currentMap.keys()) {
    if (!initialMap.has(path)) {
      return true;
    }
  }
  return false;
}

async function currentWorkspaceFiles(
  context: EvalGradeContext,
): Promise<readonly EvalArtifactManifestFile[]> {
  if (context.workspaceDir === null) {
    return context.artifacts.collected.files;
  }
  return await scanWorkspaceFiles(context.workspaceDir).catch(() => []);
}

async function fileChangedResult(
  context: EvalGradeContext,
  criterion: Extract<EvalCriterion, { kind: 'file_changed' }>,
): Promise<EvalGraderResult> {
  const initialMap = new Map(
    context.artifacts.initial.files.map((file) => [file.path, file] as const),
  );
  const current = await currentWorkspaceFiles(context);
  const currentMap = new Map(current.map((file) => [file.path, file] as const));
  const changed =
    criterion.path === undefined
      ? anyChanged(initialMap, currentMap)
      : changedByPath(initialMap, currentMap, criterion.path);
  const scopedPath = criterion.path !== undefined;
  let rationale: string;
  if (changed) {
    rationale = scopedPath ? 'file_changed' : 'workspace_changed';
  } else {
    rationale = scopedPath ? 'file_unchanged' : 'workspace_unchanged';
  }
  return checkerResultOf(criterion, changed, rationale, {
    ...(criterion.path === undefined ? {} : { path: criterion.path }),
    changed,
  });
}

async function fileResult(
  context: EvalGradeContext,
  criterion: Extract<
    EvalCriterion,
    { kind: 'file_exists' | 'file_contains' | 'file_sha256' | 'file_changed' }
  >,
): Promise<EvalGraderResult> {
  if (criterion.kind === 'file_changed') {
    return await fileChangedResult(context, criterion);
  }
  if (context.workspaceDir === null) {
    return checkerResultOf(criterion, false, 'workspace_unavailable', {
      reason: 'workspace_unavailable',
    });
  }
  const resolved = await resolveWorkspaceFileSafe(context.workspaceDir, criterion.path);
  if (criterion.kind === 'file_exists') {
    const passed = resolved !== null;
    return checkerResultOf(criterion, passed, passed ? 'file_exists' : 'file_missing', {
      exists: passed,
    });
  }
  if (resolved === null) {
    return checkerResultOf(criterion, false, 'file_missing', { exists: false });
  }
  if (criterion.kind === 'file_contains') {
    const read = await readTextFileBounded(resolved, EVAL_MAX_WORKSPACE_COPY_BYTES);
    if (read.binary) {
      return checkerResultOf(criterion, false, 'file_binary', { binary: true });
    }
    const passed = read.text.includes(criterion.value);
    return checkerResultOf(criterion, passed, passed ? 'file_contains' : 'file_missing_expected', {
      contains: passed,
    });
  }
  const bytes = await Bun.file(resolved).bytes();
  const actual = sha256Hex(bytes);
  const passed = actual === criterion.sha256.toLowerCase();
  return checkerResultOf(
    criterion,
    passed,
    passed ? 'file_sha256_matches' : 'file_sha256_differs',
    {
      expected: criterion.sha256.toLowerCase(),
      actual,
      passed,
    },
  );
}

function limitsResult(
  context: EvalGradeContext,
  criterion: Extract<EvalCriterion, { kind: 'limits' }>,
): EvalGraderResult {
  const stats = context.run.stats;
  const checks: Array<{ field: string; actual: number | null; limit: number | undefined }> = [
    { field: 'steps', actual: stats.steps, limit: criterion.maxSteps },
    { field: 'toolErrors', actual: stats.toolErrors, limit: criterion.maxToolErrors },
    { field: 'wallTimeMs', actual: stats.wallTimeMs, limit: criterion.maxWallTimeMs },
    { field: 'inputTokens', actual: stats.inputTokens, limit: criterion.maxInputTokens },
    { field: 'outputTokens', actual: stats.outputTokens, limit: criterion.maxOutputTokens },
    { field: 'costUsd', actual: stats.costUsd, limit: criterion.maxCostUsd },
  ];
  const violations: string[] = [];
  const actualEvidence: Record<string, number | null> = {};
  for (const check of checks) {
    if (check.limit === undefined) {
      continue;
    }
    actualEvidence[check.field] = check.actual;
    if (check.actual === null) {
      violations.push(`${check.field}_unavailable`);
    } else if (check.actual > check.limit) {
      violations.push(`${check.field}_exceeded`);
    }
  }
  const passed = violations.length === 0;
  return checkerResultOf(criterion, passed, passed ? 'within_limits' : 'limits_exceeded', {
    actual: actualEvidence,
    violations,
  });
}

export async function evaluateDeclarativeCriterion(
  context: EvalGradeContext,
  criterion: EvalCriterion,
): Promise<EvalGraderResult> {
  const text = textResult(criterion, context.run.finalText);
  if (text !== null) {
    return text;
  }
  if (criterion.kind === 'final_json') {
    return finalJsonResult(criterion, context.run.finalText);
  }
  if (
    criterion.kind === 'file_exists' ||
    criterion.kind === 'file_contains' ||
    criterion.kind === 'file_sha256' ||
    criterion.kind === 'file_changed'
  ) {
    return await fileResult(context, criterion);
  }
  if (criterion.kind === 'limits') {
    return limitsResult(context, criterion);
  }
  if (
    criterion.kind === 'memory_has' ||
    criterion.kind === 'memory_absent' ||
    criterion.kind === 'memory_count'
  ) {
    const outcome = evaluateMemoryCriterion(criterion, context.memorySnapshot);
    return checkerResultOf(criterion, outcome.passed, outcome.rationale, outcome.evidence);
  }
  return checkerResultOf(criterion, false, 'unsupported_criterion', { kind: criterion.kind });
}
