import {
  EVAL_MAX_CASE_TURNS,
  EVAL_MAX_CASES_PER_SUITE,
  EVAL_MAX_CRITERIA_PER_CASE,
  EVAL_MAX_PROMPT_CHARS,
  EVAL_MAX_REPEATS,
  EVAL_MAX_TITLE_CHARS,
  type EvalCase,
  type EvalCriterion,
  type EvalMemoryIsolation,
  type EvalScoringConfig,
  type EvalSuiteDefinition,
  EvalSuiteDefinitionSchema,
  type EvalTurn,
} from '@harnesys/contracts';
import { parseListField } from '../../model/list-field';
import { buildEditableCriterion } from './suite-draft-criteria';
import {
  buildLimits,
  buildRequirements,
  buildWorkspace,
  parseOptionalInt,
  parseOptionalNumber,
} from './suite-draft-fields';
import type {
  EditableCase,
  EditableCriterion,
  EditableMemoryIsolation,
  EditableSuiteDraft,
} from './suite-draft-types';

export interface SuiteBuildResult {
  definition: EvalSuiteDefinition | null;
  errors: string[];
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
  const seenIds = new Set<string>();
  criteria.forEach((criterion, index) => {
    const result = buildEditableCriterion(criterion, index);
    for (const message of result.errors) {
      errors.push(`${label}: ${message}`);
    }
    const id = criterion.id.trim();
    if (id.length > 0) {
      if (seenIds.has(id)) {
        errors.push(`${label}: Criterion ${index + 1}: id "${id}" is already used in this case`);
      }
      seenIds.add(id);
    }
    if (result.criterion) {
      built.push(result.criterion);
    }
  });
  return built;
}

function buildMemoryIsolation(
  raw: EditableMemoryIsolation,
  label: string,
  errors: string[],
): EvalMemoryIsolation | undefined {
  if (raw === '') {
    return undefined;
  }
  if (raw === 'shared' || raw === 'ephemeral') {
    return raw;
  }
  errors.push(`${label}: memory isolation must be shared or ephemeral`);
  return undefined;
}

function buildTurns(caseDraft: EditableCase, label: string, errors: string[]): EvalTurn[] | null {
  if (caseDraft.turns.length === 0) {
    errors.push(`${label}: at least one user turn is required`);
    return null;
  }
  if (caseDraft.turns.length > EVAL_MAX_CASE_TURNS) {
    errors.push(`${label}: at most ${EVAL_MAX_CASE_TURNS} turns are allowed`);
  }
  let totalChars = 0;
  const turns: EvalTurn[] = [];
  caseDraft.turns.forEach((turn, turnIndex) => {
    if (turn.text.trim().length === 0) {
      errors.push(`${label}: turn ${turnIndex + 1} text is required`);
    }
    totalChars += turn.text.length;
    turns.push({ role: turn.role, text: turn.text });
  });
  if (totalChars > EVAL_MAX_PROMPT_CHARS) {
    errors.push(`${label}: total turn text must be at most ${EVAL_MAX_PROMPT_CHARS} characters`);
  }
  return turns;
}

function buildEditableCase(
  caseDraft: EditableCase,
  index: number,
  errors: string[],
  seenCaseIds: Set<string>,
): EvalCase | null {
  const label = `Case ${index + 1}`;
  const id = caseDraft.id.trim();
  const title = caseDraft.title.trim();
  if (id.length === 0) {
    errors.push(`${label}: id is required`);
  } else if (seenCaseIds.has(id)) {
    errors.push(`${label}: id "${id}" is already used by another case`);
  } else {
    seenCaseIds.add(id);
  }
  if (title.length === 0) {
    errors.push(`${label}: title is required`);
  }
  const useTurns = caseDraft.promptMode === 'turns';
  const turns = useTurns ? buildTurns(caseDraft, label, errors) : null;
  if (!useTurns && caseDraft.prompt.trim().length === 0) {
    errors.push(`${label}: prompt is required`);
  }
  const workspace = buildWorkspace(caseDraft, label, errors);
  const criteria = buildCriteria(caseDraft.criteria, label, errors);
  const limits = buildLimits(caseDraft, label, errors);
  const memory = buildMemoryIsolation(caseDraft.memory, label, errors);
  if (errors.length > 0 || !workspace || id.length === 0 || title.length === 0) {
    return null;
  }
  const common = {
    id,
    title,
    workspace,
    ...(limits ? { limits } : {}),
    ...(memory ? { memory } : {}),
    criteria,
    tags: parseListField(caseDraft.tags),
  };
  if (useTurns) {
    if (!turns) {
      return null;
    }
    return { ...common, turns };
  }
  return { ...common, prompt: caseDraft.prompt };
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
  const requirements = buildRequirements(draft, errors);
  const memory = buildMemoryIsolation(draft.memory, 'Suite', errors);
  if (draft.cases.length === 0) {
    errors.push('Add at least one case');
  }
  if (draft.cases.length > EVAL_MAX_CASES_PER_SUITE) {
    errors.push(`A suite can have at most ${EVAL_MAX_CASES_PER_SUITE} cases`);
  }
  const caseErrors: string[] = [];
  const cases: EvalCase[] = [];
  const seenCaseIds = new Set<string>();
  draft.cases.forEach((caseDraft, index) => {
    const item = buildEditableCase(caseDraft, index, caseErrors, seenCaseIds);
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
    ...(memory ? { memory } : {}),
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
