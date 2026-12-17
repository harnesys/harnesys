import { Injectable } from '@harnesys/brix';
import type { EvalBenchResult, EvalEventFrame } from '@harnesys/contracts';
import { EvalArtifactRepositoryPort } from '../../domain/eval/eval-artifact-repository.port.ts';
import type { EvalBenchAggregate } from '../../domain/eval/eval-bench.ts';
import { EvalVariantRepositoryPort } from '../../domain/eval/eval-lab-repository.port.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import { EvalScoreRepositoryPort } from '../../domain/eval/eval-score-repository.port.ts';
import { loadEvalExperimentReadModel } from './eval-read.helpers.ts';
import { loadAllEvalEvents } from './eval-read-events.helpers.ts';
import { buildEvalExperimentReport } from './eval-report.builder.ts';
import { isLabExperiment, loadEvalAggregate } from './eval-snapshot.ts';

export interface ExportEvalResultRequest {
  orgId: string;
  benchId: string;
}

@Injectable()
export class ExportEvalResultUseCase {
  constructor(
    private readonly repository: EvalRepositoryPort,
    private readonly scores: EvalScoreRepositoryPort,
    private readonly artifacts: EvalArtifactRepositoryPort,
    private readonly variants: EvalVariantRepositoryPort,
  ) {}

  async execute(request: ExportEvalResultRequest): Promise<EvalBenchResult> {
    const aggregate = await loadEvalAggregate(this.repository, request.orgId, request.benchId);
    if (isLabExperiment(aggregate.bench, aggregate.participants)) {
      const read = await loadEvalExperimentReadModel(
        {
          repository: this.repository,
          scores: this.scores,
          artifacts: this.artifacts,
          variants: this.variants,
        },
        request.orgId,
        request.benchId,
      );
      return buildEvalExperimentReport(read);
    }
    const events = await loadAllEvalEvents(this.repository, request.orgId, request.benchId);
    return buildLegacyResult(aggregate, events);
  }
}

function buildLegacyResult(
  aggregate: EvalBenchAggregate,
  events: readonly EvalEventFrame[],
): EvalBenchResult {
  const eventsByRun = new Map<string, EvalEventFrame[]>();
  for (const frame of events) {
    const list = eventsByRun.get(frame.runId) ?? [];
    list.push(frame);
    eventsByRun.set(frame.runId, list);
  }
  const participants = [...aggregate.participants]
    .sort((left, right) => left.position - right.position)
    .map((participant) => {
      const attempts = aggregate.runs
        .filter((run) => run.participantId === participant.id)
        .sort((left, right) => left.attempt - right.attempt)
        .map((run) => ({
          id: run.id,
          attempt: run.attempt,
          status: run.status,
          prompt: run.prompt,
          startedAt: run.startedAt,
          endedAt: run.endedAt,
          wallTimeMs: run.wallTimeMs,
          stats: run.stats,
          finalText: run.finalText,
          error: run.error,
          threadId: run.threadId,
          threadRunId: run.threadRunId,
          events: (eventsByRun.get(run.id) ?? []).map((frame) => ({
            seq: frame.seq,
            at: frame.at,
            event: frame.event,
            ...(frame.trialId === undefined ? {} : { trialId: frame.trialId }),
            ...(frame.caseId === undefined ? {} : { caseId: frame.caseId }),
            ...(frame.repeatIndex === undefined ? {} : { repeatIndex: frame.repeatIndex }),
          })),
        }));
      return {
        id: participant.id,
        position: participant.position,
        target: participant.target,
        label: participant.label,
        createdAt: participant.createdAt,
        attempts,
      };
    });
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    bench: {
      id: aggregate.bench.id,
      title: aggregate.bench.title,
      prompt: aggregate.bench.prompt,
      status: aggregate.bench.status,
      createdByUserId: aggregate.bench.createdByUserId,
      createdAt: aggregate.bench.createdAt,
      updatedAt: aggregate.bench.updatedAt,
      completedAt: aggregate.bench.completedAt,
      startedAt: aggregate.bench.startedAt,
      deadlineAt: aggregate.bench.deadlineAt,
      costCapUnverified: aggregate.bench.costCapUnverified,
    },
    participants,
    verdict: aggregate.bench.verdict,
  };
}
