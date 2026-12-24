import type * as EvalLab from 'harnesys';
import { EvalLabValidation } from '../../domain/eval/eval-lab.error.ts';
import {
  compactExperimentSummary,
  EVAL_LAB_TOOL_DEFAULT_EVENTS,
  EVAL_LAB_TOOL_MAX_EVENTS,
  EVAL_LAB_TOOL_MAX_EXPERIMENTS,
  EVAL_LAB_TOOL_MIN_EVENTS,
} from './eval-lab-tools.compact.ts';
import { compactComparison, compactExperimentReport } from './eval-lab-tools.mapping.ts';
import type { EvalLabToolContext } from './eval-lab-tools.service.context.ts';
import { positiveIntInRange, requireNonEmpty } from './eval-lab-tools.service.helpers.ts';
import { compactTrialTrace, variantIdForParticipant } from './eval-lab-tools.trace.mapping.ts';

const VERDICT_OUTCOMES: readonly EvalLab.EvalLabToolVerdictOutcome[] = [
  'pending',
  'winner',
  'tie',
  'inconclusive',
];
const EVAL_LAB_TOOL_MAX_WAIT_MS = 60_000;
const EVAL_LAB_TOOL_DEFAULT_WAIT_MS = 15_000;
const EVAL_LAB_TOOL_WAIT_POLL_MS = 500;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function getExperimentOp(
  ctx: EvalLabToolContext,
  scope: EvalLab.CapabilityScope,
  input: EvalLab.EvalLabGetExperimentInput,
): Promise<EvalLab.EvalLabGetExperimentResult> {
  const benchId = requireNonEmpty(input.benchId, 'benchId');
  if (input.includeTrials !== undefined && typeof input.includeTrials !== 'boolean') {
    throw new EvalLabValidation('include_trials_invalid');
  }
  const report = await ctx.getReportUseCase.execute({ orgId: scope.orgId, benchId });
  return compactExperimentReport(report, input.includeTrials === true);
}

export async function waitExperimentOp(
  ctx: EvalLabToolContext,
  scope: EvalLab.CapabilityScope,
  input: EvalLab.EvalLabWaitExperimentInput,
): Promise<EvalLab.EvalLabWaitExperimentResult> {
  const benchId = requireNonEmpty(input.benchId, 'benchId');
  if (input.includeTrials !== undefined && typeof input.includeTrials !== 'boolean') {
    throw new EvalLabValidation('include_trials_invalid');
  }
  const timeoutMs =
    input.timeoutMs === undefined
      ? EVAL_LAB_TOOL_DEFAULT_WAIT_MS
      : positiveIntInRange(input.timeoutMs, 'timeoutMs', 0, EVAL_LAB_TOOL_MAX_WAIT_MS);
  const startedAt = Date.now();
  let report = await ctx.getReportUseCase.execute({ orgId: scope.orgId, benchId });
  while (report.bench.status === 'running' && Date.now() - startedAt < timeoutMs) {
    const remaining = timeoutMs - (Date.now() - startedAt);
    await delay(Math.max(20, Math.min(EVAL_LAB_TOOL_WAIT_POLL_MS, remaining)));
    report = await ctx.getReportUseCase.execute({ orgId: scope.orgId, benchId });
  }
  return {
    ...compactExperimentReport(report, input.includeTrials === true),
    waitedMs: Date.now() - startedAt,
    timedOut: report.bench.status === 'running',
  };
}

export async function compareVariantsOp(
  ctx: EvalLabToolContext,
  scope: EvalLab.CapabilityScope,
  input: EvalLab.EvalLabCompareVariantsInput,
): Promise<EvalLab.EvalLabCompareVariantsResult> {
  const benchId = requireNonEmpty(input.benchId, 'benchId');
  if (
    input.participantIds !== undefined &&
    (!Array.isArray(input.participantIds) ||
      input.participantIds.some((id) => typeof id !== 'string'))
  ) {
    throw new EvalLabValidation('participant_ids_invalid');
  }
  const response = await ctx.compareUseCase.execute({
    orgId: scope.orgId,
    benchId,
    ...(input.participantIds === undefined
      ? {}
      : { participantIds: input.participantIds.slice(0, 16) }),
  });
  return compactComparison(response);
}

export async function getTrialTraceOp(
  ctx: EvalLabToolContext,
  scope: EvalLab.CapabilityScope,
  input: EvalLab.EvalLabGetTrialTraceInput,
): Promise<EvalLab.EvalLabGetTrialTraceResult> {
  const benchId = requireNonEmpty(input.benchId, 'benchId');
  const trialId = requireNonEmpty(input.trialId, 'trialId');
  const maxEvents = input.maxEvents ?? EVAL_LAB_TOOL_DEFAULT_EVENTS;
  if (
    !Number.isInteger(maxEvents) ||
    maxEvents < EVAL_LAB_TOOL_MIN_EVENTS ||
    maxEvents > EVAL_LAB_TOOL_MAX_EVENTS
  ) {
    throw new EvalLabValidation('max_events_out_of_range', {
      min: EVAL_LAB_TOOL_MIN_EVENTS,
      max: EVAL_LAB_TOOL_MAX_EVENTS,
    });
  }
  const [trace, report] = await Promise.all([
    ctx.getTraceUseCase.execute({
      orgId: scope.orgId,
      benchId,
      trialId,
      fromSeq: 0,
      limit: maxEvents,
      omitReasoningDeltas: true,
    }),
    ctx.getReportUseCase.execute({ orgId: scope.orgId, benchId }),
  ]);
  const variantId = variantIdForParticipant(report, trace.trial.participantId);
  const hints = report.diagnosis.hints.filter((hint) => hint.trialIds.includes(trialId));
  return compactTrialTrace(trace, variantId, hints);
}

export async function gradeTrialOp(
  ctx: EvalLabToolContext,
  scope: EvalLab.CapabilityScope,
  input: EvalLab.EvalLabGradeTrialInput,
): Promise<EvalLab.EvalLabGradeTrialResult> {
  const benchId = requireNonEmpty(input.benchId, 'benchId');
  const trialId =
    input.trialId === undefined ? undefined : requireNonEmpty(input.trialId, 'trialId');
  const response = await ctx.gradeTrialUseCase.execute({
    orgId: scope.orgId,
    benchId,
    ...(trialId === undefined ? {} : { trialId }),
  });
  if (response.gradedCount > 0) {
    await ctx.recordAudit(scope, 'eval.trial.graded', trialId ?? benchId);
  }
  return {
    benchId: response.benchId,
    gradedCount: response.gradedCount,
    skippedCount: response.skippedCount,
    results: response.results.map((result) => ({
      trialId: result.trialId,
      graded: result.graded,
      skippedReason: result.skippedReason,
      judgeUnavailable: result.judgeUnavailable,
    })),
  };
}

export async function setVerdictOp(
  ctx: EvalLabToolContext,
  scope: EvalLab.CapabilityScope,
  input: EvalLab.EvalLabSetVerdictInput,
): Promise<EvalLab.EvalLabSetVerdictResult> {
  const benchId = requireNonEmpty(input.benchId, 'benchId');
  if (!VERDICT_OUTCOMES.includes(input.outcome)) {
    throw new EvalLabValidation('verdict_outcome_invalid');
  }
  const snapshot = await ctx.setVerdictUseCase.execute({
    orgId: scope.orgId,
    benchId,
    outcome: input.outcome,
    winnerParticipantId: input.winnerParticipantId ?? null,
    notes: input.notes ?? '',
  });
  await ctx.recordAudit(scope, 'eval.verdict.set', benchId);
  return {
    benchId,
    outcome: snapshot.bench.verdict.outcome,
    winnerParticipantId: snapshot.bench.verdict.winnerParticipantId,
    notes: snapshot.bench.verdict.notes,
  };
}

export async function cancelExperimentOp(
  ctx: EvalLabToolContext,
  scope: EvalLab.CapabilityScope,
  input: EvalLab.EvalLabCancelExperimentInput,
): Promise<EvalLab.EvalLabCancelExperimentResult> {
  const benchId = requireNonEmpty(input.benchId, 'benchId');
  const snapshot = await ctx.cancelExperimentUseCase.execute({ orgId: scope.orgId, benchId });
  await ctx.recordAudit(scope, 'eval.experiment.cancelled', benchId);
  return { benchId, status: snapshot.bench.status };
}

export async function listExperimentsOp(
  ctx: EvalLabToolContext,
  scope: EvalLab.CapabilityScope,
  input: EvalLab.EvalLabListExperimentsInput,
): Promise<EvalLab.EvalLabListExperimentsResult> {
  if (input.includeArchived !== undefined && typeof input.includeArchived !== 'boolean') {
    throw new EvalLabValidation('include_archived_invalid');
  }
  const limit = input.limit ?? 10;
  if (!Number.isInteger(limit) || limit < 1 || limit > EVAL_LAB_TOOL_MAX_EXPERIMENTS) {
    throw new EvalLabValidation('limit_out_of_range', {
      min: 1,
      max: EVAL_LAB_TOOL_MAX_EXPERIMENTS,
    });
  }
  const response = await ctx.listExperimentsUseCase.execute({
    orgId: scope.orgId,
    ...(input.includeArchived === true ? { includeArchived: true } : {}),
  });
  return {
    items: response.items
      .slice(0, limit)
      .map((item) => compactExperimentSummary(item, scope.orgId)),
  };
}
