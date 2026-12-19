import {
  EVAL_MAX_FIXTURE_BYTES,
  EVAL_MAX_REQUIREMENT_ITEM_CHARS,
  EVAL_MAX_REQUIREMENT_ITEMS,
  EVAL_WORKSPACE_OWNER_MARKER,
  type EvalCaseLimits,
  type EvalCaseWorkspace,
  EvalCaseWorkspaceSchema,
  type EvalSuiteRequirements,
} from '@harnesys/contracts';
import { parseListField } from '../../model/list-field';
import type { EditableCase, EditableSuiteDraft } from './suite-draft-types';

export function parseOptionalInt(
  raw: string,
  label: string,
  min: number,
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
  if (value < min) {
    errors.push(`${label} must be at least ${min}`);
    return undefined;
  }
  return value;
}

export function parseOptionalNumber(
  raw: string,
  label: string,
  min: number,
  max: number,
  errors: string[],
): number | undefined {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < min || value > max) {
    errors.push(`${label} must be between ${min} and ${max}`);
    return undefined;
  }
  return value;
}

export function buildLimits(
  caseDraft: EditableCase,
  label: string,
  errors: string[],
): EvalCaseLimits | undefined {
  const maxWallTimeMs = parseOptionalInt(
    caseDraft.limits.maxWallTimeMs,
    `${label}: max wall time ms`,
    1,
    errors,
  );
  const maxSteps = parseOptionalInt(caseDraft.limits.maxSteps, `${label}: max steps`, 1, errors);
  const maxCostUsdRaw = caseDraft.limits.maxCostUsd.trim();
  let maxCostUsd: number | undefined;
  if (maxCostUsdRaw.length > 0) {
    const value = Number(maxCostUsdRaw);
    if (!Number.isFinite(value) || value < 0) {
      errors.push(`${label}: max cost must be 0 or more`);
    } else {
      maxCostUsd = value;
    }
  }
  const limits: EvalCaseLimits = {};
  if (maxWallTimeMs !== undefined) {
    limits.maxWallTimeMs = maxWallTimeMs;
  }
  if (maxSteps !== undefined) {
    limits.maxSteps = maxSteps;
  }
  if (maxCostUsd !== undefined) {
    limits.maxCostUsd = maxCostUsd;
  }
  return Object.keys(limits).length > 0 ? limits : undefined;
}

export function buildWorkspace(
  caseDraft: EditableCase,
  label: string,
  errors: string[],
): EvalCaseWorkspace | null {
  if (caseDraft.workspaceKind === 'none') {
    return { kind: 'none' };
  }
  if (caseDraft.workspaceKind === 'fixture') {
    const seenPaths = new Set<string>();
    let totalBytes = 0;
    const files = caseDraft.fixtureFiles.map((file, index) => {
      const path = file.path.trim();
      if (path.length === 0) {
        errors.push(`${label}: fixture file ${index + 1} path is required`);
      } else if (path.split('/').includes(EVAL_WORKSPACE_OWNER_MARKER)) {
        errors.push(`${label}: fixture file ${index + 1} uses a reserved path`);
      } else if (seenPaths.has(path)) {
        errors.push(`${label}: fixture file ${index + 1} duplicates path "${path}"`);
      }
      seenPaths.add(path);
      totalBytes += new TextEncoder().encode(file.content).length;
      return {
        path,
        content: file.content,
        ...(file.executable ? { executable: true } : {}),
      };
    });
    if (totalBytes > EVAL_MAX_FIXTURE_BYTES) {
      errors.push(`${label}: fixture files exceed the ${EVAL_MAX_FIXTURE_BYTES} byte limit`);
    }
    return { kind: 'fixture', files };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(caseDraft.workspaceRefJson);
  } catch {
    errors.push(`${label}: workspace ref must be valid JSON`);
    return null;
  }
  const result = EvalCaseWorkspaceSchema.safeParse({ kind: 'workspaceRef', ref: parsed });
  if (!result.success) {
    const issue = result.error.issues[0];
    errors.push(`${label}: workspace ref is invalid (${issue?.message ?? 'invalid'})`);
    return null;
  }
  if (result.data.kind !== 'workspaceRef') {
    errors.push(`${label}: workspace ref is invalid`);
    return null;
  }
  if (result.data.ref.kind !== 'folder') {
    errors.push(`${label}: only folder workspace references are supported in this version`);
    return null;
  }
  if (result.data.ref.path.trim().length === 0) {
    errors.push(`${label}: workspace folder path is required`);
    return null;
  }
  return result.data;
}

function validateRequirementList(values: readonly string[], label: string, errors: string[]): void {
  if (values.length > EVAL_MAX_REQUIREMENT_ITEMS) {
    errors.push(`Requirements: ${label} can have at most ${EVAL_MAX_REQUIREMENT_ITEMS} items`);
  }
  const seen = new Set<string>();
  for (const value of values) {
    if (value.length > EVAL_MAX_REQUIREMENT_ITEM_CHARS) {
      errors.push(
        `Requirements: ${label} item "${value.slice(0, 24)}…" is longer than ${EVAL_MAX_REQUIREMENT_ITEM_CHARS} characters`,
      );
    }
    if (seen.has(value)) {
      errors.push(`Requirements: ${label} contains duplicate "${value}"`);
    }
    seen.add(value);
  }
}

export function buildRequirements(
  draft: EditableSuiteDraft,
  errors: string[],
): EvalSuiteRequirements {
  const tools = parseListField(draft.requirements.tools);
  const skills = parseListField(draft.requirements.skills);
  const runnerIds = parseListField(draft.requirements.runnerIds);
  validateRequirementList(tools, 'required tools', errors);
  validateRequirementList(skills, 'required skills', errors);
  validateRequirementList(runnerIds, 'required runner ids', errors);
  const requirements: EvalSuiteRequirements = {};
  if (tools.length > 0) {
    requirements.tools = tools;
  }
  if (skills.length > 0) {
    requirements.skills = skills;
  }
  if (runnerIds.length > 0) {
    requirements.runnerIds = runnerIds;
  }
  if (draft.requirements.workspace) {
    requirements.workspace = true;
  }
  return requirements;
}
