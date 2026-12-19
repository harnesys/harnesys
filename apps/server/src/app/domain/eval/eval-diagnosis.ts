import {
  EVAL_JUDGE_DEFAULT_MIN_SCORE,
  type EvalCriterion,
  type EvalDiagnosisHint,
  type EvalEventFrame,
  type EvalRun,
  type EvalScoringConfig,
  type EvalTrialArtifact,
  type EvalTrialDiagnosis,
  type EvalTrialScoreSummary,
} from '@harnesys/contracts';
import { compareEvalArtifacts, evalArtifactManifestEntries } from './eval-artifact-diff.ts';
import type { EvalTrialRecord } from './eval-bench.ts';
import {
  diagnoseContextBlowup,
  diagnoseToolLoopAndErrors,
  type EvalDiagnosisCase,
} from './eval-diagnosis-signals.ts';
import { addTaxonomy, type TaxonomyEvidence } from './eval-diagnosis-taxonomy.ts';
import { isEvalRunTerminal } from './eval-policy.ts';
import { isToolEvent, summarizeEvalTrialTimeline } from './eval-timeline.ts';

export type { EvalDiagnosisCase } from './eval-diagnosis-signals.ts';
export {
  findFirstTimelineDivergence,
  phaseOfEvent,
  summarizeEvalTrialTimeline,
} from './eval-timeline.ts';
export { compareEvalArtifacts, evalArtifactManifestEntries };

const FILE_CRITERION_KINDS = new Set([
  'file_exists',
  'file_contains',
  'file_sha256',
  'file_changed',
]);

export interface EvalTrialDiagnosisInput {
  trial: EvalTrialRecord;
  run: EvalRun | null;
  score: EvalTrialScoreSummary;
  artifacts: readonly EvalTrialArtifact[];
  events: readonly EvalEventFrame[];
  caseDefinition: EvalDiagnosisCase | null;
  scoring: EvalScoringConfig;
  hints?: EvalDiagnosisHint[];
}

function diagnoseRunFailure(run: EvalRun | null, list: TaxonomyEvidence[]): void {
  if (run === null || !isEvalRunTerminal(run.status)) {
    return;
  }
  if (run.status === 'failed') {
    addTaxonomy(list, 'run_failed', `run:${run.id}:error:${run.error?.code ?? 'unknown'}`);
    return;
  }
  if (run.status === 'timed_out') {
    addTaxonomy(list, 'timed_out', `run:${run.id}:timed_out`);
    return;
  }
  if (run.status === 'cancelled') {
    addTaxonomy(list, 'cancelled', `run:${run.id}:cancelled:${run.error?.code ?? 'cancelled'}`);
    return;
  }
  if (run.finalText === null || run.finalText.trim().length === 0) {
    addTaxonomy(list, 'no_final_text', `run:${run.id}:final_text_missing`);
  }
}

function addToolLimitEvidence(
  score: EvalTrialScoreSummary,
  caseDefinition: EvalDiagnosisCase | null,
  list: TaxonomyEvidence[],
): void {
  const failedKeys = new Set(
    score.criteria
      .filter((criterion) => criterion.effective?.passed === false)
      .map((criterion) => criterion.criterionKey),
  );
  for (const criterion of caseDefinition?.criteria ?? []) {
    if (
      criterion.kind === 'limits' &&
      criterion.maxToolErrors !== undefined &&
      failedKeys.has(criterion.id)
    ) {
      addTaxonomy(
        list,
        'tool_errors',
        `criterion:${criterion.id}:maxToolErrors:${criterion.maxToolErrors}`,
      );
    }
  }
}

function addFileCriterionSignal(
  criterion: EvalCriterion & { path?: string },
  manifestPaths: ReadonlySet<string>,
  hasPatchText: boolean,
  list: TaxonomyEvidence[],
): void {
  const path = criterion.path;
  if (criterion.kind === 'file_changed' && path === undefined) {
    const code = hasPatchText ? 'artifact_mismatch' : 'artifact_missing';
    addTaxonomy(
      list,
      code,
      `criterion:${criterion.id}:file_changed:${hasPatchText ? 'patch' : 'no_patch'}`,
    );
    return;
  }
  if (path !== undefined && !manifestPaths.has(path)) {
    addTaxonomy(list, 'artifact_missing', `criterion:${criterion.id}:${criterion.kind}:${path}`);
    return;
  }
  if (criterion.kind !== 'file_exists') {
    addTaxonomy(
      list,
      'artifact_mismatch',
      `criterion:${criterion.id}:${criterion.kind}:${path ?? '*'}`,
    );
  }
}

function diagnoseArtifacts(
  score: EvalTrialScoreSummary,
  caseDefinition: EvalDiagnosisCase | null,
  artifacts: readonly EvalTrialArtifact[],
  list: TaxonomyEvidence[],
): void {
  const failedKeys = new Set(
    score.criteria
      .filter((criterion) => criterion.effective?.passed === false)
      .map((criterion) => criterion.criterionKey),
  );
  const manifestPaths = new Set(evalArtifactManifestEntries(artifacts).map((entry) => entry.path));
  const patch = artifacts.find((artifact) => artifact.kind === 'patch') ?? null;
  const hasPatchText = patch !== null && (patch.contentText ?? '').length > 0;
  for (const criterion of caseDefinition?.criteria ?? []) {
    if (!FILE_CRITERION_KINDS.has(criterion.kind) || !failedKeys.has(criterion.id)) {
      continue;
    }
    addFileCriterionSignal(criterion, manifestPaths, hasPatchText, list);
  }
}

export function diagnoseEvalTrial(input: EvalTrialDiagnosisInput): EvalTrialDiagnosis {
  const list: TaxonomyEvidence[] = [];
  diagnoseRunFailure(input.run, list);
  const failedKeys = input.score.criteria
    .filter((criterion) => criterion.effective?.passed === false)
    .map((criterion) => criterion.criterionKey);
  for (const criterion of input.score.criteria) {
    if (criterion.effective?.passed === false) {
      addTaxonomy(list, 'missed_check', `criterion:${criterion.criterionKey}:failed`);
    }
  }
  const definitions = new Map(
    (input.caseDefinition?.criteria ?? []).map((item) => [item.id, item] as const),
  );
  for (const key of failedKeys) {
    const definition = definitions.get(key);
    const entry = input.score.criteria.find((item) => item.criterionKey === key);
    if (
      definition?.kind === 'judge' &&
      entry?.effective?.graderKind === 'judge' &&
      entry.effective.score !== null
    ) {
      const threshold =
        definition.minScore ?? input.scoring.passThreshold ?? EVAL_JUDGE_DEFAULT_MIN_SCORE;
      if (entry.effective.score < threshold) {
        addTaxonomy(
          list,
          'low_judge_score',
          `criterion:${key}:judge_score:${entry.effective.score}`,
        );
      }
    }
  }
  const toolEvents = input.events.filter((frame) => isToolEvent(frame.event));
  if (failedKeys.length > 0 && toolEvents.length === 0) {
    addTaxonomy(list, 'wrong_tool', 'events:no_tool_calls');
  }
  diagnoseToolLoopAndErrors(input.run, input.events, list);
  addToolLimitEvidence(input.score, input.caseDefinition, list);
  diagnoseContextBlowup(input.run, input.caseDefinition, input.events, list);
  diagnoseArtifacts(input.score, input.caseDefinition, input.artifacts, list);
  return {
    taxonomy: list,
    hints: input.hints ?? [],
    timeline: summarizeEvalTrialTimeline(input.events),
  };
}
