import {
  EVAL_JUDGE_DEFAULT_MIN_SCORE,
  type EvalCriterion,
  type EvalDiagnosisHint,
  type EvalEventFrame,
  type EvalFailureTaxonomy,
  type EvalRun,
  type EvalScoringConfig,
  type EvalTrialArtifact,
  type EvalTrialDiagnosis,
  type EvalTrialScoreSummary,
} from '@harnesys/contracts';
import { compareEvalArtifacts, evalArtifactManifestEntries } from './eval-artifact-diff.ts';
import type { EvalTrialRecord } from './eval-bench.ts';
import { isEvalRunTerminal } from './eval-policy.ts';
import {
  canonicalFingerprint,
  isToolEvent,
  sortedFrames,
  summarizeEvalTrialTimeline,
} from './eval-timeline.ts';

export {
  findFirstTimelineDivergence,
  phaseOfEvent,
  summarizeEvalTrialTimeline,
} from './eval-timeline.ts';
export { compareEvalArtifacts, evalArtifactManifestEntries };

export const EVAL_DIAGNOSIS_TOOL_ERROR_THRESHOLD = 3;
export const EVAL_DIAGNOSIS_TOKEN_GROWTH_FACTOR = 4;
export const EVAL_DIAGNOSIS_MIN_GROWTH_TOKENS = 1_000;

const FILE_CRITERION_KINDS = new Set([
  'file_exists',
  'file_contains',
  'file_sha256',
  'file_changed',
]);

export interface EvalDiagnosisCase {
  criteria: readonly EvalCriterion[];
}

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

interface TaxonomyEvidence {
  code: EvalFailureTaxonomy;
  evidence: string[];
}

function addTaxonomy(list: TaxonomyEvidence[], code: EvalFailureTaxonomy, evidence: string): void {
  const existing = list.find((entry) => entry.code === code);
  if (existing === undefined) {
    list.push({ code, evidence: [evidence.slice(0, 400)] });
    return;
  }
  if (existing.evidence.length < 20 && !existing.evidence.includes(evidence.slice(0, 400))) {
    existing.evidence.push(evidence.slice(0, 400));
  }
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

function recordToolFailure(
  frame: EvalEventFrame,
  failureCounts: Map<string, number>,
  list: TaxonomyEvidence[],
): number {
  const event = frame.event;
  if (event.type !== 'tool.completed' || event.ok) {
    return 0;
  }
  const failures = (failureCounts.get(event.name) ?? 0) + 1;
  failureCounts.set(event.name, failures);
  if (failures >= 2) {
    addTaxonomy(list, 'tool_loop', `event:${frame.seq}:repeat_failure:${event.name}`);
  }
  return 1;
}

function recordToolStart(
  frame: EvalEventFrame,
  state: { previousFingerprint: string | null; consecutive: number },
  list: TaxonomyEvidence[],
): void {
  const event = frame.event;
  if (event.type !== 'tool.started') {
    return;
  }
  const fingerprint = `${event.name}:${canonicalFingerprint(event.input)}`;
  state.consecutive = fingerprint === state.previousFingerprint ? state.consecutive + 1 : 1;
  state.previousFingerprint = fingerprint;
  if (state.consecutive >= 3) {
    addTaxonomy(list, 'tool_loop', `event:${frame.seq}:repeat_tool:${event.name}`);
  }
}

function addToolLoopEvidence(ordered: readonly EvalEventFrame[], list: TaxonomyEvidence[]): number {
  const state = { previousFingerprint: null as string | null, consecutive: 0 };
  const failureCounts = new Map<string, number>();
  let failedTools = 0;
  for (const frame of ordered) {
    recordToolStart(frame, state, list);
    failedTools += recordToolFailure(frame, failureCounts, list);
  }
  return failedTools;
}

function diagnoseToolLoopAndErrors(
  run: EvalRun | null,
  events: readonly EvalEventFrame[],
  list: TaxonomyEvidence[],
): void {
  const failedTools = addToolLoopEvidence(sortedFrames(events), list);
  const toolErrors = Math.max(run?.stats.toolErrors ?? 0, failedTools);
  if (toolErrors >= EVAL_DIAGNOSIS_TOOL_ERROR_THRESHOLD) {
    addTaxonomy(list, 'tool_errors', `run:${run?.id ?? 'none'}:tool_errors:${toolErrors}`);
  }
}

function addInputLimitEvidence(
  run: EvalRun | null,
  caseDefinition: EvalDiagnosisCase | null,
  list: TaxonomyEvidence[],
): void {
  const inputTokens = run?.stats.inputTokens ?? null;
  if (inputTokens === null) {
    return;
  }
  for (const criterion of caseDefinition?.criteria ?? []) {
    if (criterion.kind !== 'limits' || criterion.maxInputTokens === undefined) {
      continue;
    }
    if (inputTokens >= criterion.maxInputTokens) {
      addTaxonomy(
        list,
        'context_blowup',
        `criterion:${criterion.id}:maxInputTokens:${criterion.maxInputTokens}`,
      );
    }
  }
}

function scanContextSignals(events: readonly EvalEventFrame[]): {
  compactions: number;
  inputTokens: number[];
} {
  let compactions = 0;
  const inputTokens: number[] = [];
  for (const frame of events) {
    const event = frame.event;
    if (event.type === 'run.notice' && event.code.toLowerCase().includes('compact')) {
      compactions += 1;
    }
    if (event.type === 'usage' && event.inputTokens !== null) {
      inputTokens.push(event.inputTokens);
    }
  }
  return { compactions, inputTokens };
}

function addTokenGrowthEvidence(inputTokens: readonly number[], list: TaxonomyEvidence[]): void {
  if (inputTokens.length < 2) {
    return;
  }
  const positives = inputTokens.filter((value) => value > 0);
  if (positives.length === 0) {
    return;
  }
  const firstPositive = Math.min(...positives);
  const maxTokens = Math.max(...inputTokens);
  const grew =
    maxTokens >= firstPositive * EVAL_DIAGNOSIS_TOKEN_GROWTH_FACTOR &&
    maxTokens >= EVAL_DIAGNOSIS_MIN_GROWTH_TOKENS;
  if (grew) {
    addTaxonomy(list, 'context_blowup', `events:input_token_growth:${firstPositive}->${maxTokens}`);
  }
}

function diagnoseContextBlowup(
  run: EvalRun | null,
  caseDefinition: EvalDiagnosisCase | null,
  events: readonly EvalEventFrame[],
  list: TaxonomyEvidence[],
): void {
  addInputLimitEvidence(run, caseDefinition, list);
  const signals = scanContextSignals(events);
  if (signals.compactions >= 2) {
    addTaxonomy(list, 'context_blowup', `events:compaction_notices:${signals.compactions}`);
  }
  addTokenGrowthEvidence(signals.inputTokens, list);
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
