import type { EvalScore, EvalScoreDraft } from '@harnesys/contracts';

export interface EvalScoreListFilter {
  trialId?: string;
  runId?: string;
}

export abstract class EvalScoreRepositoryPort {
  abstract appendScores(
    orgId: string,
    benchId: string,
    trialId: string,
    runId: string,
    scores: readonly EvalScoreDraft[],
  ): Promise<EvalScore[]>;
  abstract listScores(
    orgId: string,
    benchId: string,
    filter?: EvalScoreListFilter,
  ): Promise<EvalScore[]>;
  abstract listTrialIds(orgId: string, benchId: string): Promise<string[]>;
}
