import type {
  EvalAggregateView,
  EvalEventFrame,
  EvalExperimentReport,
  EvalJsonValue,
  EvalOutcomeCounts,
  EvalScoreView,
  EvalTrialReport,
  EvalTrialTrace,
} from '@harnesys/contracts';
import type {
  EvalLabCompareVariantsResult,
  EvalLabGetExperimentResult,
  EvalLabGetTrialTraceResult,
  EvalLabToolTraceEvent,
  EvalLabToolTraceScore,
  EvalLabToolTrialSummary,
  EvalLabToolVariantReport,
} from 'harnesys';
import { evalTrialOutcome } from '../../domain/eval/eval-aggregates.ts';
import {
  compactAggregate,
  compactText,
  EVAL_LAB_TOOL_MAX_CASES,
  EVAL_LAB_TOOL_MAX_DELTAS,
  EVAL_LAB_TOOL_MAX_EVENTS,
  EVAL_LAB_TOOL_MAX_FAILURES,
  EVAL_LAB_TOOL_MAX_NOTES,
  EVAL_LAB_TOOL_MAX_SCORES,
  EVAL_LAB_TOOL_MAX_TRIALS,
  EVAL_LAB_TOOL_PROMOTION_HINT,
} from './eval-lab-tools.compact.ts';

function compactTrialSummary(trial: EvalTrialReport): EvalLabToolTrialSummary {
  const outcome = evalTrialOutcome(trial.trial.latestRun, trial.scores);
  return {
    trialId: trial.trial.id,
    participantId: trial.trial.participantId,
    caseId: trial.trial.caseId,
    repeatIndex: trial.trial.repeatIndex,
    variantId: trial.variantId,
    status: trial.trial.latestRun?.status ?? null,
    outcome,
    passed: trial.scores.passed,
    score: trial.scores.score,
  };
}

function recommendedVariantOf(aggregates: readonly EvalAggregateView[]): string | undefined {
  let best: { variantId: string; successRate: number | null; scoreMean: number | null } | null =
    null;
  for (const aggregate of aggregates) {
    if (aggregate.variantId === null) {
      continue;
    }
    if (aggregate.successRate === null && aggregate.score === null) {
      continue;
    }
    const candidate = {
      variantId: aggregate.variantId,
      successRate: aggregate.successRate,
      scoreMean: aggregate.score?.mean ?? null,
    };
    if (best === null || candidateBetter(candidate, best)) {
      best = candidate;
    }
  }
  return best?.variantId;
}

function candidateBetter(
  left: { successRate: number | null; scoreMean: number | null },
  right: { successRate: number | null; scoreMean: number | null },
): boolean {
  const leftRate = left.successRate ?? -1;
  const rightRate = right.successRate ?? -1;
  if (leftRate !== rightRate) {
    return leftRate > rightRate;
  }
  const leftMean = left.scoreMean ?? -1;
  const rightMean = right.scoreMean ?? -1;
  return leftMean > rightMean;
}

function progressOf(report: EvalExperimentReport) {
  let completed = 0;
  let failed = 0;
  let running = 0;
  let queued = 0;
  for (const trial of report.trials) {
    const status = trial.trial.latestRun?.status;
    if (status === 'completed') {
      completed += 1;
    } else if (status === 'failed' || status === 'cancelled' || status === 'timed_out') {
      failed += 1;
    } else if (status === 'pending' || status === 'running') {
      running += 1;
    } else if (status === 'queued') {
      queued += 1;
    }
  }
  return { trialsTotal: report.trials.length, completed, failed, running, queued };
}

export function compactExperimentReport(
  report: EvalExperimentReport,
  includeTrials: boolean,
): EvalLabGetExperimentResult {
  const variants: EvalLabToolVariantReport[] = report.aggregates.slice(0, 10).map((aggregate) => ({
    participantId: aggregate.participantId,
    variantId: aggregate.variantId,
    label: compactText(aggregate.label, 120),
    isolation: aggregate.isolation,
    aggregates: compactAggregate(aggregate),
  }));
  const result: EvalLabGetExperimentResult = {
    benchId: report.bench.id,
    title: compactText(report.bench.title, 120),
    status: report.bench.status,
    progress: progressOf(report),
    suite:
      report.suite === null
        ? null
        : {
            key: report.suite.suiteKey,
            version: report.suite.version,
            hash: report.suite.hash,
            name: compactText(report.suite.definition.name, 120),
          },
    variants,
    topFailures: report.diagnosis.taxonomy.slice(0, EVAL_LAB_TOOL_MAX_FAILURES).map((entry) => ({
      taxonomy: entry.code,
      count: entry.count,
      exampleTrialId: entry.exampleTrialIds[0] ?? null,
    })),
    flakyCaseCount: report.flaky.length,
    pendingGrades: report.pendingGrades.length,
    promotionHint: EVAL_LAB_TOOL_PROMOTION_HINT,
  };
  const recommended = recommendedVariantOf(report.aggregates);
  if (recommended !== undefined) {
    result.recommendedVariantId = recommended;
  }
  if (includeTrials) {
    result.trials = report.trials.slice(0, EVAL_LAB_TOOL_MAX_TRIALS).map(compactTrialSummary);
  }
  return result;
}

export function compactComparison(response: {
  rows: { caseId: string; outcomesByParticipant: Record<string, EvalOutcomeCounts> }[];
  aggregateDeltas: {
    participantId: string;
    vsParticipantId: string;
    successRateDelta: number | null;
    scoreMeanDelta: number | null;
    costDelta: number | null;
    stepsDelta: number | null;
  }[];
  notes: string[];
}): EvalLabCompareVariantsResult {
  return {
    rows: response.rows.slice(0, EVAL_LAB_TOOL_MAX_CASES).map((row) => {
      const outcomesByParticipant: Record<
        string,
        { passed: number; failed: number; runFailed: number; pending: number }
      > = {};
      for (const [participantId, counts] of Object.entries(row.outcomesByParticipant).slice(
        0,
        10,
      )) {
        outcomesByParticipant[participantId] = {
          passed: counts.passed,
          failed: counts.failed,
          runFailed: counts.runFailed,
          pending: counts.pending,
        };
      }
      return { caseId: row.caseId, outcomesByParticipant };
    }),
    aggregateDeltas: response.aggregateDeltas.slice(0, EVAL_LAB_TOOL_MAX_DELTAS).map((delta) => ({
      participantId: delta.participantId,
      vsParticipantId: delta.vsParticipantId,
      successRateDelta: delta.successRateDelta,
      scoreMeanDelta: delta.scoreMeanDelta,
      costDelta: delta.costDelta,
      stepsDelta: delta.stepsDelta,
    })),
    notes: response.notes.slice(0, EVAL_LAB_TOOL_MAX_NOTES).map((note) => compactText(note, 200)),
  };
}

function effectiveScoreSummary(score: EvalScoreView | null): EvalLabToolTraceScore {
  if (score === null) {
    return {
      criterionKey: '',
      effective: null,
      passed: null,
      score: null,
      rationale: '',
      evidence: null,
    };
  }
  return {
    criterionKey: score.criterionKey,
    effective: {
      graderKind: score.graderKind,
      graderId: score.graderId,
      graderVersion: score.graderVersion,
      passed: score.passed,
      score: score.score,
      confidence: score.confidence,
    },
    passed: score.passed,
    score: score.score,
    rationale: compactText(score.rationale, 500),
    evidence: compactEvidence(score.evidence),
  };
}

function compactEvidence(evidence: EvalJsonValue): string | null {
  if (evidence === null) {
    return null;
  }
  try {
    const text = JSON.stringify(evidence);
    return text === undefined ? null : compactText(text, 400);
  } catch {
    return null;
  }
}

function compactTraceEvent(frame: EvalEventFrame): EvalLabToolTraceEvent {
  const event = frame.event;
  const base: EvalLabToolTraceEvent = {
    seq: frame.seq,
    type: event.type,
    at: frame.at,
    ...(frame.caseId === undefined ? {} : { caseId: frame.caseId }),
    ...(frame.repeatIndex === undefined ? {} : { repeatIndex: frame.repeatIndex }),
  };
  if (event.type === 'tool.started') {
    return { ...base, toolName: event.name };
  }
  if (event.type === 'tool.completed') {
    return { ...base, toolName: event.name, ok: event.ok };
  }
  if (event.type === 'text.delta' || event.type === 'reasoning.delta') {
    return { ...base, text: compactText(event.text, 200) };
  }
  if (event.type === 'run.completed') {
    return { ...base, text: compactText(event.finalText, 200) };
  }
  if (event.type === 'run.failed') {
    return { ...base, code: event.code, text: compactText(event.message, 200) };
  }
  if (event.type === 'run.cancelled' || event.type === 'run.timedOut') {
    return { ...base, text: compactText(event.reason, 200) };
  }
  if (event.type === 'run.notice') {
    return { ...base, code: event.code, text: compactText(event.message, 200) };
  }
  return base;
}

export function compactTrialTrace(
  trace: EvalTrialTrace,
  variantId: string | null,
  hints: { kind: string; message: string; count: number; trialIds: string[] }[],
): EvalLabGetTrialTraceResult {
  const latestRun = trace.trial.latestRun;
  const scores: EvalLabToolTraceScore[] = trace.scores.criteria
    .slice(0, EVAL_LAB_TOOL_MAX_SCORES)
    .map((criterion) => {
      const effective = effectiveScoreSummary(criterion.effective);
      return {
        ...effective,
        criterionKey: criterion.criterionKey,
      };
    });
  return {
    trial: {
      id: trace.trial.id,
      caseId: trace.trial.caseId,
      repeatIndex: trace.trial.repeatIndex,
      participantId: trace.trial.participantId,
      variantId,
      runId: latestRun?.id ?? null,
      status: latestRun?.status ?? null,
      error: latestRun?.error ?? null,
    },
    scores,
    diagnosis: {
      taxonomy: trace.diagnosis.taxonomy.slice(0, 12).map((entry) => ({
        code: entry.code,
        evidence: entry.evidence.slice(0, 5).map((item) => compactText(item, 200)),
      })),
      hints: hints.slice(0, 10).map((hint) => ({
        kind: hint.kind,
        message: compactText(hint.message, 300),
        count: hint.count,
        trialIds: hint.trialIds.slice(0, 5),
      })),
    },
    events: trace.events.slice(0, EVAL_LAB_TOOL_MAX_EVENTS).map(compactTraceEvent),
  };
}

export function variantIdForParticipant(report: EvalExperimentReport, participantId: string) {
  const participant = report.participants.find((item) => item.id === participantId);
  return participant?.target.kind === 'variant' ? participant.target.variantId : null;
}
