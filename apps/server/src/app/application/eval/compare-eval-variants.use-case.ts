import { Injectable } from '@harnesys/brix';
import type { EvalCompareVariantsResponse } from '@harnesys/contracts';
import { EvalParticipantNotFound } from '../../domain/eval/eval.error.ts';
import { EvalArtifactRepositoryPort } from '../../domain/eval/eval-artifact-repository.port.ts';
import type { EvalParticipant } from '../../domain/eval/eval-bench.ts';
import { buildEvalVariantComparison } from '../../domain/eval/eval-compare.ts';
import { EvalVariantRepositoryPort } from '../../domain/eval/eval-lab-repository.port.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import { EvalScoreRepositoryPort } from '../../domain/eval/eval-score-repository.port.ts';
import { resolveEffectiveSuiteCases } from '../../domain/eval/eval-suite.ts';
import type { EvalExperimentReadModel, EvalTrialRead } from './eval-read.helpers.ts';
import { loadEvalExperimentReadModel } from './eval-read.helpers.ts';
import { variantHashOf } from './eval-report.builder.ts';

export interface CompareEvalVariantsRequest {
  orgId: string;
  benchId: string;
  participantIds?: readonly string[];
}

function selectParticipants(
  read: EvalExperimentReadModel,
  participantIds: readonly string[] | undefined,
): EvalParticipant[] {
  if (participantIds === undefined) {
    return read.participants;
  }
  const byId = new Map(read.participants.map((item) => [item.id, item] as const));
  const selected: EvalParticipant[] = [];
  const seen = new Set<string>();
  for (const participantId of participantIds) {
    const participant = byId.get(participantId);
    if (participant === undefined) {
      throw new EvalParticipantNotFound(participantId);
    }
    if (seen.has(participantId)) {
      continue;
    }
    seen.add(participantId);
    selected.push(participant);
  }
  return selected;
}

function orderedCaseIds(read: EvalExperimentReadModel): string[] {
  const ids = resolveEffectiveSuiteCases(
    read.aggregate.bench.suite,
    read.aggregate.bench.prompt,
  ).map((item) => item.id);
  const known = new Set(ids);
  for (const trial of read.trialReads) {
    if (!known.has(trial.trial.caseId)) {
      known.add(trial.trial.caseId);
      ids.push(trial.trial.caseId);
    }
  }
  return ids;
}

@Injectable()
export class CompareEvalVariantsUseCase {
  constructor(
    private readonly repository: EvalRepositoryPort,
    private readonly scores: EvalScoreRepositoryPort,
    private readonly artifacts: EvalArtifactRepositoryPort,
    private readonly variants: EvalVariantRepositoryPort,
  ) {}

  async execute(request: CompareEvalVariantsRequest): Promise<EvalCompareVariantsResponse> {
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
    const selected = selectParticipants(read, request.participantIds);
    const entries = selected.map((participant) => {
      const aggregate = read.aggregateResult.aggregates.find(
        (item) => item.participantId === participant.id,
      );
      if (aggregate === undefined) {
        throw new EvalParticipantNotFound(participant.id);
      }
      const trialReads: EvalTrialRead[] = read.trialReads.filter(
        (trial) => trial.participant.id === participant.id,
      );
      return {
        participant,
        variantHash: variantHashOf(read.aggregate, participant, read.variantViews).variantHash,
        aggregate,
        trials: trialReads.map((trial) => ({
          trial: trial.trial,
          latestRun: trial.latestRun,
          scoreSummary: trial.scoreSummary,
          artifacts: trial.artifacts,
          events: trial.events,
        })),
      };
    });
    return buildEvalVariantComparison({
      benchId: request.benchId,
      caseIds: orderedCaseIds(read),
      entries,
      warnings: read.warnings,
    });
  }
}
