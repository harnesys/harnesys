import { Injectable } from '@harnesys/brix';
import type { EvalScore } from '@harnesys/contracts';
import { EvalValidation } from '../../domain/eval/eval.error.ts';
import { latestRunOfTrial } from '../../domain/eval/eval-policy.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import { EvalScoreRepositoryPort } from '../../domain/eval/eval-score-repository.port.ts';
import { resolveEffectiveTrialScore } from '../../domain/eval/eval-scoring.ts';
import {
  defaultEvalScoringConfig,
  type EvalTrialScoresResponse,
  type EvalTrialScoresView,
  resolveBenchCase,
  toEvalScoreView,
} from './eval-score.helpers.ts';
import { loadEvalAggregate } from './eval-snapshot.ts';

export interface GetEvalTrialScoresRequest {
  orgId: string;
  benchId: string;
  trialId?: string;
}

@Injectable()
export class GetEvalTrialScoresUseCase {
  constructor(
    private readonly repository: EvalRepositoryPort,
    private readonly scores: EvalScoreRepositoryPort,
  ) {}

  async execute(request: GetEvalTrialScoresRequest): Promise<EvalTrialScoresResponse> {
    const aggregate = await loadEvalAggregate(this.repository, request.orgId, request.benchId);
    const trials = await this.repository.getTrials(request.orgId, request.benchId);
    const selected =
      request.trialId === undefined
        ? trials
        : trials.filter((trial) => trial.id === request.trialId);
    if (request.trialId !== undefined && selected.length === 0) {
      throw new EvalValidation('trial_not_found', { trialId: request.trialId });
    }
    const scoreRows = await this.scores.listScores(
      request.orgId,
      request.benchId,
      request.trialId === undefined ? undefined : { trialId: request.trialId },
    );
    const scoresByTrial = new Map<string, EvalScore[]>();
    for (const score of scoreRows) {
      const list = scoresByTrial.get(score.trialId) ?? [];
      list.push(score);
      scoresByTrial.set(score.trialId, list);
    }
    const views: EvalTrialScoresView[] = selected.map((trial) => {
      const trialScores = scoresByTrial.get(trial.id) ?? [];
      const resolvedCase = resolveBenchCase(aggregate.bench, trial.caseId);
      const criteria = resolvedCase?.criteria ?? [];
      const scoring = resolvedCase?.scoring ?? defaultEvalScoringConfig();
      const summary = resolveEffectiveTrialScore(trialScores, scoring, criteria);
      const latestRun = latestRunOfTrial(aggregate.runs, trial.id);
      return {
        trialId: trial.id,
        participantId: trial.participantId,
        caseId: trial.caseId,
        repeatIndex: trial.repeatIndex,
        runId: latestRun?.id ?? null,
        scores: trialScores.map(toEvalScoreView),
        summary,
      };
    });
    return { benchId: request.benchId, trials: views };
  }
}
