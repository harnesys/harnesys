import type {
  EvalDeterminism,
  EvalDiagnosisHint,
  EvalEventFrame,
  EvalExperimentDiagnosis,
  EvalFailureTaxonomy,
  EvalPendingGrade,
  EvalScore,
  EvalScoringConfig,
  EvalTrialArtifact,
  EvalTrialDiagnosis,
  EvalTrialScoreSummary,
  EvalVariantView,
} from '@harnesys/contracts';
import type { EvalAggregateBuildResult } from '../../domain/eval/eval-aggregates.ts';
import {
  buildEvalDeterminism,
  buildEvalExperimentAggregates,
  evalParticipantIsolation,
  evalTrialOutcome,
} from '../../domain/eval/eval-aggregates.ts';
import type { EvalArtifactRepositoryPort } from '../../domain/eval/eval-artifact-repository.port.ts';
import type {
  EvalBenchAggregate,
  EvalParticipant,
  EvalRun,
  EvalTrialRecord,
} from '../../domain/eval/eval-bench.ts';
import { diagnoseEvalTrial } from '../../domain/eval/eval-diagnosis.ts';
import type { EvalVariantRepositoryPort } from '../../domain/eval/eval-lab-repository.port.ts';
import { isEvalRunTerminal, latestRunOfTrial } from '../../domain/eval/eval-policy.ts';
import type { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import type { EvalScoreRepositoryPort } from '../../domain/eval/eval-score-repository.port.ts';
import { resolveEffectiveTrialScore } from '../../domain/eval/eval-scoring.ts';
import { resolveEffectiveSuiteCases } from '../../domain/eval/eval-suite.ts';
import { loadAllEvalEvents } from './eval-read-events.helpers.ts';
import {
  defaultEvalScoringConfig,
  type ResolvedBenchCase,
  resolveBenchCase,
} from './eval-score.helpers.ts';
import { loadEvalAggregate } from './eval-snapshot.ts';
import { loadEvalVariant, toEvalVariantView } from './eval-variant.helpers.ts';

export { loadAllEvalEvents, toEvalTrialArtifactView } from './eval-read-events.helpers.ts';

export interface EvalReadDeps {
  repository: EvalRepositoryPort;
  scores: EvalScoreRepositoryPort;
  artifacts: EvalArtifactRepositoryPort;
  variants: EvalVariantRepositoryPort;
}

export interface EvalTrialReadBase {
  trial: EvalTrialRecord;
  participant: EvalParticipant;
  runs: EvalRun[];
  latestRun: EvalRun | null;
  caseDefinition: ResolvedBenchCase | null;
  scoring: EvalScoringConfig;
  scoreSummary: EvalTrialScoreSummary;
  scoreRows: EvalScore[];
  artifacts: EvalTrialArtifact[];
  events: EvalEventFrame[];
}

export interface EvalTrialRead extends EvalTrialReadBase {
  diagnosis: EvalTrialDiagnosis;
}

export interface EvalExperimentReadModel {
  orgId: string;
  benchId: string;
  aggregate: EvalBenchAggregate;
  participants: EvalParticipant[];
  trials: EvalTrialRecord[];
  trialReads: EvalTrialRead[];
  scoreRows: EvalScore[];
  artifactRows: EvalTrialArtifact[];
  events: EvalEventFrame[];
  variantViews: EvalVariantView[];
  aggregateResult: EvalAggregateBuildResult;
  determinism: EvalDeterminism;
  warnings: string[];
  costCapUnverified: boolean;
  experimentDiagnosis: EvalExperimentDiagnosis;
  pendingGrades: EvalPendingGrade[];
}

function trialComparator(
  participants: readonly EvalParticipant[],
  cases: readonly { id: string }[],
): (left: EvalTrialRecord, right: EvalTrialRecord) => number {
  const positions = new Map(participants.map((item) => [item.id, item.position] as const));
  const caseOrder = new Map(cases.map((item, index) => [item.id, index] as const));
  return (left, right) => {
    const leftPosition = positions.get(left.participantId) ?? Number.MAX_SAFE_INTEGER;
    const rightPosition = positions.get(right.participantId) ?? Number.MAX_SAFE_INTEGER;
    if (leftPosition !== rightPosition) {
      return leftPosition - rightPosition;
    }
    const leftCase = caseOrder.get(left.caseId) ?? Number.MAX_SAFE_INTEGER;
    const rightCase = caseOrder.get(right.caseId) ?? Number.MAX_SAFE_INTEGER;
    if (leftCase !== rightCase) {
      return leftCase - rightCase;
    }
    if (left.repeatIndex !== right.repeatIndex) {
      return left.repeatIndex - right.repeatIndex;
    }
    if (left.createdAt !== right.createdAt) {
      return left.createdAt.localeCompare(right.createdAt);
    }
    return left.id.localeCompare(right.id);
  };
}

function eventsByRunOf(events: readonly EvalEventFrame[]): Map<string, EvalEventFrame[]> {
  const map = new Map<string, EvalEventFrame[]>();
  for (const frame of events) {
    const list = map.get(frame.runId) ?? [];
    list.push(frame);
    map.set(frame.runId, list);
  }
  return map;
}

interface TrialReadContext {
  aggregate: EvalBenchAggregate;
  participantsById: ReadonlyMap<string, EvalParticipant>;
  scores: readonly EvalScore[];
  artifacts: readonly EvalTrialArtifact[];
  eventsByRun: ReadonlyMap<string, EvalEventFrame[]>;
}

function buildTrialReadBase(trial: EvalTrialRecord, context: TrialReadContext): EvalTrialReadBase {
  const participant = context.participantsById.get(trial.participantId);
  if (participant === undefined) {
    throw new Error(`eval participant missing for trial ${trial.id}`);
  }
  const runs = context.aggregate.runs
    .filter((run) => run.trialId === trial.id)
    .sort((left, right) => left.attempt - right.attempt);
  const latestRun = latestRunOfTrial(context.aggregate.runs, trial.id);
  const resolvedCase = resolveBenchCase(context.aggregate.bench, trial.caseId);
  const scoring = resolvedCase?.scoring ?? defaultEvalScoringConfig();
  const trialScores = context.scores.filter((score) => score.trialId === trial.id);
  const scoreSummary = resolveEffectiveTrialScore(
    trialScores,
    scoring,
    resolvedCase?.criteria ?? [],
  );
  const latestArtifacts = context.artifacts.filter(
    (artifact) =>
      artifact.trialId === trial.id && (latestRun === null || artifact.runId === latestRun.id),
  );
  return {
    trial,
    participant,
    runs,
    latestRun,
    caseDefinition: resolvedCase,
    scoring,
    scoreSummary,
    scoreRows: trialScores,
    artifacts: latestArtifacts,
    events: latestRun === null ? [] : (context.eventsByRun.get(latestRun.id) ?? []),
  };
}

export function trialContributesToFailureDiagnosis(read: {
  latestRun: Pick<EvalRun, 'status'> | null;
  scoreSummary: EvalTrialScoreSummary;
}): boolean {
  const outcome = evalTrialOutcome(read.latestRun, read.scoreSummary);
  return outcome === 'failed' || outcome === 'run_failed';
}

export function trialHasPendingGrade(read: {
  latestRun: Pick<EvalRun, 'status'> | null;
  scoreSummary: EvalTrialScoreSummary;
}): boolean {
  return read.latestRun?.status === 'completed' && read.scoreSummary.pending;
}

function buildExperimentDiagnosis(
  trialReads: readonly EvalTrialRead[],
  hints: readonly EvalDiagnosisHint[],
  costCapUnverified: boolean,
): EvalExperimentDiagnosis {
  const byCode = new Map<EvalFailureTaxonomy, { count: number; examples: string[] }>();
  for (const trialRead of trialReads) {
    if (!trialContributesToFailureDiagnosis(trialRead)) {
      continue;
    }
    for (const entry of trialRead.diagnosis.taxonomy) {
      const current = byCode.get(entry.code) ?? { count: 0, examples: [] };
      current.count += 1;
      if (current.examples.length < 5 && !current.examples.includes(trialRead.trial.id)) {
        current.examples.push(trialRead.trial.id);
      }
      byCode.set(entry.code, current);
    }
  }
  return {
    taxonomy: [...byCode.entries()]
      .map(([code, value]) => ({
        code,
        count: value.count,
        exampleTrialIds: value.examples,
      }))
      .sort((left, right) => right.count - left.count || left.code.localeCompare(right.code)),
    hints: [...hints],
    costCapUnverified,
  };
}

function costCapIsUnverified(
  aggregate: EvalBenchAggregate,
  trialReads: readonly EvalTrialRead[],
): boolean {
  if (aggregate.bench.costCapUnverified) {
    return true;
  }
  if (aggregate.bench.budget?.maxCostUsd === undefined) {
    return false;
  }
  return trialReads.some(
    (read) =>
      read.latestRun !== null &&
      isEvalRunTerminal(read.latestRun.status) &&
      (read.latestRun.stats.costUsd === null || read.latestRun.stats.costBasis === 'unavailable'),
  );
}

async function loadVariantsForParticipants(
  variants: EvalVariantRepositoryPort,
  orgId: string,
  participants: readonly EvalParticipant[],
): Promise<EvalVariantView[]> {
  const ids: string[] = [];
  for (const participant of participants) {
    if (participant.target.kind === 'variant' && !ids.includes(participant.target.variantId)) {
      ids.push(participant.target.variantId);
    }
  }
  const views: EvalVariantView[] = [];
  for (const variantId of ids) {
    const variant = await loadEvalVariant(variants, orgId, variantId);
    views.push(toEvalVariantView(variant));
  }
  return views;
}

export async function loadEvalExperimentReadModel(
  deps: EvalReadDeps,
  orgId: string,
  benchId: string,
): Promise<EvalExperimentReadModel> {
  const aggregate = await loadEvalAggregate(deps.repository, orgId, benchId);
  const [trials, scoreRows, artifactRows, events, variantViews] = await Promise.all([
    deps.repository.getTrials(orgId, benchId),
    deps.scores.listScores(orgId, benchId),
    deps.artifacts.listArtifacts(orgId, benchId),
    loadAllEvalEvents(deps.repository, orgId, benchId),
    loadVariantsForParticipants(deps.variants, orgId, aggregate.participants),
  ]);
  const participants = [...aggregate.participants].sort(
    (left, right) => left.position - right.position,
  );
  const participantsById = new Map(participants.map((item) => [item.id, item] as const));
  const cases = resolveEffectiveSuiteCases(aggregate.bench.suite, aggregate.bench.prompt);
  const sortedTrials = [...trials].sort(trialComparator(participants, cases));
  const eventsByRun = eventsByRunOf(events);
  const readContext: TrialReadContext = {
    aggregate,
    participantsById,
    scores: scoreRows,
    artifacts: artifactRows,
    eventsByRun,
  };
  const baseReads = sortedTrials.map((trial) => buildTrialReadBase(trial, readContext));
  const aggregateResult = buildEvalExperimentAggregates(
    participants.map((participant) => ({
      participant,
      isolation: evalParticipantIsolation(participant),
      trials: baseReads
        .filter((read) => read.participant.id === participant.id)
        .map((read) => ({
          trial: read.trial,
          latestRun: read.latestRun,
          score: read.scoreSummary,
          artifacts: read.artifacts,
        })),
    })),
  );
  const trialReads: EvalTrialRead[] = baseReads.map((base) => ({
    ...base,
    diagnosis: diagnoseEvalTrial({
      trial: base.trial,
      run: base.latestRun,
      score: base.scoreSummary,
      artifacts: base.artifacts,
      events: base.events,
      caseDefinition: base.caseDefinition,
      scoring: base.scoring,
      hints: aggregateResult.hints.filter((hint) => hint.trialIds.includes(base.trial.id)),
    }),
  }));
  const costCapUnverified = costCapIsUnverified(aggregate, trialReads);
  const warnings: string[] = [];
  if (costCapUnverified) {
    warnings.push('cost_cap_unverified');
  }
  const pendingGrades: EvalPendingGrade[] = trialReads
    .filter((read) => trialHasPendingGrade(read))
    .map((read) => ({
      trialId: read.trial.id,
      participantId: read.trial.participantId,
      caseId: read.trial.caseId,
      repeatIndex: read.trial.repeatIndex,
    }));
  return {
    orgId,
    benchId,
    aggregate,
    participants,
    trials: sortedTrials,
    trialReads,
    scoreRows,
    artifactRows,
    events,
    variantViews,
    aggregateResult,
    determinism: buildEvalDeterminism(aggregate.bench.options),
    warnings,
    costCapUnverified,
    experimentDiagnosis: buildExperimentDiagnosis(
      trialReads,
      aggregateResult.hints,
      costCapUnverified,
    ),
    pendingGrades,
  };
}
