import {
  EVAL_DEFAULT_SCORE_PRECEDENCE,
  EVAL_OVERALL_SCORE_KEY,
  type EvalCriterion,
  type EvalEffectiveCriterionScore,
  type EvalGraderKind,
  type EvalPinnedSuite,
  type EvalScoreDraft,
  EvalScoreDraftSchema,
  type EvalScoreView,
  type EvalScoringConfig,
  type EvalTrialScoreSummary,
} from '@harnesys/contracts';
import { EvalGradeValidation } from './eval-lab.error.ts';

const DEFAULT_CRITERION_WEIGHT = 1;
const DEFAULT_CRITERION_REQUIRED = true;

function clampUnit(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function toScoreView(score: EvalScoreView): EvalScoreView {
  return {
    id: score.id,
    trialId: score.trialId,
    runId: score.runId,
    criterionKey: score.criterionKey,
    graderKind: score.graderKind,
    graderId: score.graderId,
    graderVersion: score.graderVersion,
    passed: score.passed,
    score: score.score,
    confidence: score.confidence,
    rationale: score.rationale,
    evidence: score.evidence,
    provenance: score.provenance,
    createdAt: score.createdAt,
  };
}

function compareScoreLatest(left: EvalScoreView, right: EvalScoreView): number {
  const leftMs = Date.parse(left.createdAt);
  const rightMs = Date.parse(right.createdAt);
  if (Number.isFinite(leftMs) && Number.isFinite(rightMs) && leftMs !== rightMs) {
    return rightMs - leftMs;
  }
  if (left.createdAt !== right.createdAt) {
    return right.createdAt.localeCompare(left.createdAt);
  }
  return right.id.localeCompare(left.id);
}

export function criterionWeight(criterion: EvalCriterion): number {
  return criterion.weight ?? DEFAULT_CRITERION_WEIGHT;
}

export function criterionRequired(criterion: EvalCriterion): boolean {
  return criterion.required ?? DEFAULT_CRITERION_REQUIRED;
}

export function sortEvalScoresLatestFirst(scores: readonly EvalScoreView[]): EvalScoreView[] {
  return scores.map(toScoreView).sort(compareScoreLatest);
}

function normalizeEffectiveScore(score: EvalScoreView): number | null {
  if (score.score !== null) {
    return clampUnit(score.score);
  }
  if (score.passed !== null) {
    return score.passed ? 1 : 0;
  }
  return null;
}

function resolveCriterionScoresFromSorted(
  criteria: readonly EvalCriterion[],
  sortedScores: readonly EvalScoreView[],
  scoring: EvalScoringConfig,
): EvalEffectiveCriterionScore[] {
  const precedence: readonly EvalGraderKind[] =
    scoring.precedence.length > 0 ? scoring.precedence : EVAL_DEFAULT_SCORE_PRECEDENCE;
  const byCriterion = new Map<string, EvalScoreView[]>();
  for (const score of sortedScores) {
    const list = byCriterion.get(score.criterionKey);
    if (list === undefined) {
      byCriterion.set(score.criterionKey, [score]);
    } else {
      list.push(score);
    }
  }
  return criteria.map((criterion) => {
    const scores = byCriterion.get(criterion.id) ?? [];
    let effective: EvalScoreView | null = null;
    for (const kind of precedence) {
      const candidate = scores.find((score) => score.graderKind === kind);
      if (candidate !== undefined) {
        effective = candidate;
        break;
      }
    }
    return {
      criterionKey: criterion.id,
      weight: criterionWeight(criterion),
      required: criterionRequired(criterion),
      pending: effective === null,
      effective,
      scores,
    };
  });
}

export function resolveEffectiveCriterionScores(
  criteria: readonly EvalCriterion[],
  scores: readonly EvalScoreView[],
  scoring: EvalScoringConfig,
): EvalEffectiveCriterionScore[] {
  return resolveCriterionScoresFromSorted(criteria, sortEvalScoresLatestFirst(scores), scoring);
}

function computeWeightedScore(criteria: readonly EvalEffectiveCriterionScore[]): number | null {
  let weighted = 0;
  let totalWeight = 0;
  for (const item of criteria) {
    if (item.effective === null) {
      return null;
    }
    const value = normalizeEffectiveScore(item.effective);
    if (value === null) {
      return null;
    }
    weighted += value * item.weight;
    totalWeight += item.weight;
  }
  return totalWeight > 0 ? clampUnit(weighted / totalWeight) : null;
}

function computePassed(
  criteria: readonly EvalEffectiveCriterionScore[],
  scoring: EvalScoringConfig,
  score: number | null,
): boolean | null {
  if (scoring.passRule === 'all_required') {
    return criteria.every((item) => !item.required || item.effective?.passed === true);
  }
  const threshold = scoring.passThreshold ?? 0;
  return score !== null && score >= threshold;
}

export function resolveEffectiveTrialScore(
  scores: readonly EvalScoreView[],
  scoring: EvalScoringConfig,
  criteria: readonly EvalCriterion[],
): EvalTrialScoreSummary {
  const sorted = sortEvalScoresLatestFirst(scores);
  const criteriaScores = resolveCriterionScoresFromSorted(criteria, sorted, scoring);
  const override =
    sorted.find(
      (score) => score.criterionKey === EVAL_OVERALL_SCORE_KEY && score.graderKind === 'human',
    ) ?? null;
  const anyPending = criteriaScores.some((item) => item.pending);
  let pending = criteriaScores.length > 0 && anyPending;
  let score: number | null = null;
  let passed: boolean | null = null;
  if (criteriaScores.length > 0) {
    if (!anyPending) {
      score = computeWeightedScore(criteriaScores);
      passed = computePassed(criteriaScores, scoring, score);
    }
  }
  if (override !== null) {
    if (override.passed !== null) {
      passed = override.passed;
    }
    if (override.score !== null) {
      score = clampUnit(override.score);
    }
    pending = false;
  }
  return { passed, score, pending, criteria: criteriaScores };
}

export function hasAutoGradeScores(scores: readonly EvalScoreView[], runId: string): boolean {
  return scores.some(
    (score) =>
      score.runId === runId && (score.graderKind === 'checker' || score.graderKind === 'judge'),
  );
}

export function isCriterionKeyAllowedForSuite(
  suite: EvalPinnedSuite | null,
  criterionKey: string,
  caseId?: string,
): boolean {
  if (criterionKey === EVAL_OVERALL_SCORE_KEY) {
    return true;
  }
  if (suite === null) {
    return false;
  }
  const cases =
    caseId === undefined
      ? suite.definition.cases
      : suite.definition.cases.filter((item) => item.id === caseId);
  return cases.some((item) => item.criteria.some((criterion) => criterion.id === criterionKey));
}

export function assertCriterionKeyAllowedForSuite(
  suite: EvalPinnedSuite | null,
  criterionKey: string,
  caseId?: string,
): void {
  if (!isCriterionKeyAllowedForSuite(suite, criterionKey, caseId)) {
    throw new EvalGradeValidation('criterion_key_unknown', {
      criterionKey,
      caseId: caseId ?? null,
    });
  }
}

export function assertEvalScoreDraftValid(draft: EvalScoreDraft): EvalScoreDraft {
  const parsed = EvalScoreDraftSchema.safeParse(draft);
  if (!parsed.success) {
    throw new EvalGradeValidation('score_draft_invalid', { issues: parsed.error.issues });
  }
  if (parsed.data.criterionKey === EVAL_OVERALL_SCORE_KEY && parsed.data.graderKind !== 'human') {
    throw new EvalGradeValidation('overall_score_human_only', {
      graderKind: parsed.data.graderKind,
    });
  }
  return parsed.data;
}
