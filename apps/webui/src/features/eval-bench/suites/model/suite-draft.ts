import {
  EVAL_MAX_CASES_PER_SUITE,
  EVAL_MAX_CRITERIA_PER_CASE,
  EVAL_MAX_REPEATS,
  EVAL_MAX_TITLE_CHARS,
  type EvalCase,
  type EvalCaseLimits,
  EvalCaseWorkspaceSchema,
  type EvalCriterion,
  type EvalScoringConfig,
  type EvalSuiteDefinition,
  EvalSuiteDefinitionSchema,
  type EvalSuiteRequirements,
} from '@harnesys/contracts';
import { parseListField } from '../../model/list-field';
import { buildEditableCriterion } from './suite-draft-criteria';
import type { EditableCase, EditableCriterion, EditableSuiteDraft } from './suite-draft-types';

export interface SuiteBuildResult {
  definition: EvalSuiteDefinition | null;
  errors: string[];
}

function parseOptionalInt(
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

function parseOptionalNumber(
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

function buildLimits(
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

function buildWorkspace(caseDraft: EditableCase, label: string, errors: string[]) {
  if (caseDraft.workspaceKind === 'none') {
    return { kind: 'none' as const };
  }
  if (caseDraft.workspaceKind === 'fixture') {
    const files = caseDraft.fixtureFiles.map((file, index) => {
      const path = file.path.trim();
      if (path.length === 0) {
        errors.push(`${label}: fixture file ${index + 1} path is required`);
      }
      return {
        path,
        content: file.content,
        ...(file.executable ? { executable: true } : {}),
      };
    });
    return { kind: 'fixture' as const, files };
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
  return result.data;
}

function buildCriteria(
  criteria: EditableCriterion[],
  label: string,
  errors: string[],
): EvalCriterion[] {
  if (criteria.length > EVAL_MAX_CRITERIA_PER_CASE) {
    errors.push(`${label}: at most ${EVAL_MAX_CRITERIA_PER_CASE} criteria per case`);
  }
  const built: EvalCriterion[] = [];
  criteria.forEach((criterion, index) => {
    const result = buildEditableCriterion(criterion, index);
    for (const message of result.errors) {
      errors.push(`${label}: ${message}`);
    }
    if (result.criterion) {
      built.push(result.criterion);
    }
  });
  return built;
}

function buildEditableCase(
  caseDraft: EditableCase,
  index: number,
  errors: string[],
): EvalCase | null {
  const label = `Case ${index + 1}`;
  const id = caseDraft.id.trim();
  const title = caseDraft.title.trim();
  if (id.length === 0) {
    errors.push(`${label}: id is required`);
  }
  if (title.length === 0) {
    errors.push(`${label}: title is required`);
  }
  if (caseDraft.prompt.trim().length === 0) {
    errors.push(`${label}: prompt is required`);
  }
  const workspace = buildWorkspace(caseDraft, label, errors);
  const criteria = buildCriteria(caseDraft.criteria, label, errors);
  const limits = buildLimits(caseDraft, label, errors);
  if (errors.length > 0 || !workspace || id.length === 0 || title.length === 0) {
    return null;
  }
  return {
    id,
    title,
    prompt: caseDraft.prompt,
    workspace,
    ...(limits ? { limits } : {}),
    criteria,
    tags: parseListField(caseDraft.tags),
  };
}

function buildScoring(draft: EditableSuiteDraft, errors: string[]): EvalScoringConfig {
  const scoringDraft = draft.scoring;
  const precedence = [...new Set(scoringDraft.precedence)];
  if (precedence.length === 0) {
    errors.push('Scoring: select at least one grader in the precedence list');
  }
  const providerId = scoringDraft.judgeProviderId.trim();
  const modelId = scoringDraft.judgeModelId.trim();
  let judgeModelRef: { providerId: string; modelId: string } | null;
  if (providerId.length > 0 && modelId.length > 0) {
    judgeModelRef = { providerId, modelId };
  } else {
    if (providerId.length > 0 || modelId.length > 0) {
      errors.push('Scoring: judge model provider and model id must both be set');
    }
    judgeModelRef = null;
  }
  const thresholdRaw = scoringDraft.passThreshold.trim();
  let passThreshold: number | undefined;
  if (thresholdRaw.length > 0) {
    passThreshold = parseOptionalNumber(thresholdRaw, 'Scoring: pass threshold', 0, 1, errors);
  }
  if (scoringDraft.passRule === 'weighted_threshold' && passThreshold === undefined) {
    errors.push('Scoring: pass threshold is required for weighted_threshold');
  }
  return {
    passRule: scoringDraft.passRule,
    ...(passThreshold === undefined ? {} : { passThreshold }),
    precedence: precedence.length > 0 ? precedence : ['human', 'checker', 'judge'],
    judgeModelRef,
  };
}

function buildRequirements(draft: EditableSuiteDraft): EvalSuiteRequirements {
  const tools = parseListField(draft.requirements.tools);
  const skills = parseListField(draft.requirements.skills);
  const runnerIds = parseListField(draft.requirements.runnerIds);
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

export function buildSuiteDefinition(draft: EditableSuiteDraft): SuiteBuildResult {
  const errors: string[] = [];
  const name = draft.name.trim();
  if (name.length === 0) {
    errors.push('Suite name is required');
  }
  if (name.length > EVAL_MAX_TITLE_CHARS) {
    errors.push(`Suite name must be at most ${EVAL_MAX_TITLE_CHARS} characters`);
  }
  if (draft.description.length > 4000) {
    errors.push('Suite description must be at most 4000 characters');
  }
  const repeats = parseOptionalInt(draft.defaultRepeats, 'Default repeats', 1, errors);
  if (repeats === undefined) {
    errors.push('Default repeats is required');
  } else if (repeats > EVAL_MAX_REPEATS) {
    errors.push(`Default repeats must be at most ${EVAL_MAX_REPEATS}`);
  }
  const scoring = buildScoring(draft, errors);
  const requirements = buildRequirements(draft);
  if (draft.cases.length === 0) {
    errors.push('Add at least one case');
  }
  if (draft.cases.length > EVAL_MAX_CASES_PER_SUITE) {
    errors.push(`A suite can have at most ${EVAL_MAX_CASES_PER_SUITE} cases`);
  }
  const caseErrors: string[] = [];
  const cases: EvalCase[] = [];
  draft.cases.forEach((caseDraft, index) => {
    const item = buildEditableCase(caseDraft, index, caseErrors);
    if (item) {
      cases.push(item);
    }
  });
  errors.push(...caseErrors);
  if (errors.length > 0 || repeats === undefined) {
    return { definition: null, errors };
  }
  const candidate: EvalSuiteDefinition = {
    schemaVersion: 1,
    name,
    description: draft.description,
    tags: parseListField(draft.tags),
    defaultRepeats: repeats,
    scoring,
    requirements,
    cases,
  };
  const parsed = EvalSuiteDefinitionSchema.safeParse(candidate);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const path = issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
      errors.push(`${path}${issue.message}`);
    }
    return { definition: null, errors };
  }
  return { definition: parsed.data, errors: [] };
}
