import { Injectable } from '@harnesys/brix';
import {
  EVAL_MAX_TRACE_EVENTS,
  EVAL_TRACE_DEFAULT_EVENTS,
  EVAL_TRACE_MAX_MEMORY_NOTES,
  EVAL_TRACE_MAX_TOOL_CALLS,
  type EvalEventFrame,
  type EvalTrialTrace,
  type EvalTrialView,
} from '@harnesys/contracts';
import { EvalValidation } from '../../domain/eval/eval.error.ts';
import { EvalArtifactRepositoryPort } from '../../domain/eval/eval-artifact-repository.port.ts';
import { diagnoseEvalTrial } from '../../domain/eval/eval-diagnosis.ts';
import { EVAL_EVENT_REPLAY_PAGE, latestRunOfTrial } from '../../domain/eval/eval-policy.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import { EvalScoreRepositoryPort } from '../../domain/eval/eval-score-repository.port.ts';
import { resolveEffectiveTrialScore } from '../../domain/eval/eval-scoring.ts';
import { projectEvalTrace } from '../../domain/eval/eval-trace-projection.ts';
import { toEvalTrialArtifactView } from './eval-read-events.helpers.ts';
import { defaultEvalScoringConfig, resolveBenchCase } from './eval-score.helpers.ts';
import { loadEvalAggregate, requireEvalParticipant, toEvalRunView } from './eval-snapshot.ts';

export interface GetEvalTrialTraceRequest {
  orgId: string;
  benchId: string;
  trialId: string;
  fromSeq?: number;
  limit?: number;
  omitReasoningDeltas?: boolean;
}

function normalizeTraceQuery(request: GetEvalTrialTraceRequest): {
  fromSeq: number;
  limit: number;
} {
  const fromSeq =
    request.fromSeq !== undefined && Number.isSafeInteger(request.fromSeq) && request.fromSeq >= 0
      ? request.fromSeq
      : 0;
  const limit = request.limit ?? EVAL_TRACE_DEFAULT_EVENTS;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > EVAL_MAX_TRACE_EVENTS) {
    throw new EvalValidation('trace_limit_invalid', {
      limit,
      max: EVAL_MAX_TRACE_EVENTS,
    });
  }
  return { fromSeq, limit };
}

function matchesTrialEvent(frame: EvalEventFrame, runId: string | null, trialId: string): boolean {
  if (runId !== null) {
    return frame.runId === runId;
  }
  return frame.trialId === trialId;
}

async function loadTrialEvents(
  repository: EvalRepositoryPort,
  orgId: string,
  benchId: string,
  runId: string | null,
  trialId: string,
): Promise<EvalEventFrame[]> {
  const events: EvalEventFrame[] = [];
  let cursor = 0;
  for (;;) {
    const page = await repository.listEventsAfter(orgId, benchId, cursor, EVAL_EVENT_REPLAY_PAGE);
    for (const frame of page) {
      if (frame.seq <= cursor) {
        continue;
      }
      cursor = frame.seq;
      if (matchesTrialEvent(frame, runId, trialId)) {
        events.push(frame);
      }
    }
    if (page.length < EVAL_EVENT_REPLAY_PAGE) {
      return events;
    }
  }
}

@Injectable()
export class GetEvalTrialTraceUseCase {
  constructor(
    private readonly repository: EvalRepositoryPort,
    private readonly scores: EvalScoreRepositoryPort,
    private readonly artifacts: EvalArtifactRepositoryPort,
  ) {}

  async execute(request: GetEvalTrialTraceRequest): Promise<EvalTrialTrace> {
    const query = normalizeTraceQuery(request);
    const aggregate = await loadEvalAggregate(this.repository, request.orgId, request.benchId);
    const trials = await this.repository.getTrials(request.orgId, request.benchId);
    const trial = trials.find((item) => item.id === request.trialId);
    if (trial === undefined) {
      throw new EvalValidation('trial_not_found', { trialId: request.trialId });
    }
    requireEvalParticipant(aggregate, trial.participantId);
    const runs = aggregate.runs
      .filter((run) => run.trialId === trial.id)
      .sort((left, right) => left.attempt - right.attempt);
    const latestRun = latestRunOfTrial(aggregate.runs, trial.id);
    const [scoreRows, artifactRows] = await Promise.all([
      this.scores.listScores(request.orgId, request.benchId, { trialId: trial.id }),
      this.artifacts.listArtifacts(request.orgId, request.benchId, { trialId: trial.id }),
    ]);
    const resolvedCase = resolveBenchCase(aggregate.bench, trial.caseId);
    const scoring = resolvedCase?.scoring ?? defaultEvalScoringConfig();
    const scoreSummary = resolveEffectiveTrialScore(
      scoreRows,
      scoring,
      resolvedCase?.criteria ?? [],
    );
    const trialArtifacts = artifactRows.filter(
      (artifact) => latestRun === null || artifact.runId === latestRun.id,
    );
    const allEvents = await loadTrialEvents(
      this.repository,
      request.orgId,
      request.benchId,
      latestRun?.id ?? null,
      trial.id,
    );
    const diagnosis = diagnoseEvalTrial({
      trial,
      run: latestRun,
      score: scoreSummary,
      artifacts: trialArtifacts,
      events: allEvents,
      caseDefinition: resolvedCase,
      scoring,
      hints: [],
    });
    const trialView: EvalTrialView = {
      id: trial.id,
      participantId: trial.participantId,
      caseId: trial.caseId,
      repeatIndex: trial.repeatIndex,
      createdAt: trial.createdAt,
      latestRun: latestRun === null ? null : toEvalRunView(latestRun),
      runCount: runs.length,
    };
    const visibleEvents =
      request.omitReasoningDeltas === true
        ? allEvents.filter((frame) => frame.event.type !== 'reasoning.delta')
        : allEvents;
    const remaining = visibleEvents.filter((frame) => frame.seq > query.fromSeq);
    const pageEvents = remaining.slice(0, query.limit);
    const hasMore = remaining.length > query.limit;
    const projection = projectEvalTrace(allEvents);
    return {
      trial: trialView,
      run: latestRun === null ? null : toEvalRunView(latestRun),
      scores: scoreSummary,
      diagnosis,
      events: pageEvents,
      toolCalls: projection.toolCalls.slice(0, EVAL_TRACE_MAX_TOOL_CALLS),
      memoryNotes: projection.memoryNotes.slice(0, EVAL_TRACE_MAX_MEMORY_NOTES),
      artifacts: trialArtifacts.map(toEvalTrialArtifactView),
      pagination: {
        fromSeq: query.fromSeq,
        limit: query.limit,
        hasMore,
        nextFromSeq: hasMore ? (pageEvents.at(-1)?.seq ?? query.fromSeq) : null,
      },
    };
  }
}
