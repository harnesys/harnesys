import {
  EVAL_DEFAULT_SCORE_PRECEDENCE,
  type EvalCase,
  type EvalCaseWorkspace,
  type EvalCriterion,
  type EvalScore,
  type EvalScoreView,
  type EvalScoringConfig,
  type EvalTurn,
  resolveEvalCaseTurns,
} from '@harnesys/contracts';
import type { EvalBench } from '../../domain/eval/eval-bench.ts';
import { promptTextOfEvalTurns, resolveEffectiveSuiteCases } from '../../domain/eval/eval-suite.ts';

export interface ResolvedBenchCase {
  caseId: string;
  prompt: string;
  turns: EvalTurn[];
  workspace: EvalCaseWorkspace;
  criteria: EvalCriterion[];
  scoring: EvalScoringConfig;
}

export type { EvalTrialScoresResponse, EvalTrialScoresView } from '@harnesys/contracts';

export function defaultEvalScoringConfig(): EvalScoringConfig {
  return { passRule: 'all_required', precedence: [...EVAL_DEFAULT_SCORE_PRECEDENCE] };
}

export function toEvalScoreView(score: EvalScore): EvalScoreView {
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

export function resolveBenchCase(bench: EvalBench, caseId: string): ResolvedBenchCase | null {
  const cases: EvalCase[] = resolveEffectiveSuiteCases(bench.suite, bench.prompt);
  const found = cases.find((item) => item.id === caseId);
  if (found === undefined) {
    return null;
  }
  const turns = resolveEvalCaseTurns(found);
  return {
    caseId: found.id,
    prompt: promptTextOfEvalTurns(turns),
    turns,
    workspace: found.workspace,
    criteria: [...found.criteria],
    scoring: bench.suite?.definition.scoring ?? defaultEvalScoringConfig(),
  };
}
