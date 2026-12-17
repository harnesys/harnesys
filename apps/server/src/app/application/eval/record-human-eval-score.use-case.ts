import { Injectable } from '@harnesys/brix';
import { type EvalScoreDraft, RecordHumanEvalScoreBodySchema } from '@harnesys/contracts';
import { EvalGradeValidation } from '../../domain/eval/eval-lab.error.ts';
import { latestRunOfTrial } from '../../domain/eval/eval-policy.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import { EvalScoreRepositoryPort } from '../../domain/eval/eval-score-repository.port.ts';
import {
  assertCriterionKeyAllowedForSuite,
  assertEvalScoreDraftValid,
} from '../../domain/eval/eval-scoring.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import type { EvalTrialScoresResponse } from './eval-score.helpers.ts';
import { loadEvalAggregate } from './eval-snapshot.ts';
import {
  type GetEvalTrialScoresRequest,
  GetEvalTrialScoresUseCase,
} from './get-eval-trial-scores.use-case.ts';

export interface RecordHumanEvalScoreRequest {
  orgId: string;
  benchId: string;
  trialId: string;
  principal: UserPrincipal;
  criterionKey: string;
  passed?: boolean;
  score?: number;
  notes: string;
}

@Injectable()
export class RecordHumanEvalScoreUseCase {
  constructor(
    private readonly repository: EvalRepositoryPort,
    private readonly scores: EvalScoreRepositoryPort,
    private readonly getTrialScores: GetEvalTrialScoresUseCase,
  ) {}

  async execute(request: RecordHumanEvalScoreRequest): Promise<EvalTrialScoresResponse> {
    const parsed = RecordHumanEvalScoreBodySchema.safeParse({
      criterionKey: request.criterionKey,
      ...(request.passed === undefined ? {} : { passed: request.passed }),
      ...(request.score === undefined ? {} : { score: request.score }),
      notes: request.notes,
    });
    if (!parsed.success) {
      throw new EvalGradeValidation('human_score_invalid', { issues: parsed.error.issues });
    }
    const body = parsed.data;
    const aggregate = await loadEvalAggregate(this.repository, request.orgId, request.benchId);
    const trials = await this.repository.getTrials(request.orgId, request.benchId);
    const trial = trials.find((item) => item.id === request.trialId);
    if (trial === undefined) {
      throw new EvalGradeValidation('trial_not_found', {
        benchId: request.benchId,
        trialId: request.trialId,
      });
    }
    assertCriterionKeyAllowedForSuite(aggregate.bench.suite, body.criterionKey, trial.caseId);
    const latestRun = latestRunOfTrial(aggregate.runs, trial.id);
    if (latestRun === null) {
      throw new EvalGradeValidation('trial_run_missing', {
        benchId: request.benchId,
        trialId: request.trialId,
      });
    }
    const draft: EvalScoreDraft = {
      criterionKey: body.criterionKey,
      graderKind: 'human',
      graderId: request.principal.userId,
      graderVersion: 'human-v1',
      passed: body.passed ?? null,
      score: body.score ?? null,
      confidence: null,
      rationale: body.notes,
      evidence: body.notes.length > 0 ? { notes: body.notes } : null,
      provenance: {
        kind: 'human',
        recordedByUserId: request.principal.userId,
      },
    };
    assertEvalScoreDraftValid(draft);
    await this.scores.appendScores(request.orgId, request.benchId, trial.id, latestRun.id, [draft]);
    const scoresRequest: GetEvalTrialScoresRequest = {
      orgId: request.orgId,
      benchId: request.benchId,
      trialId: trial.id,
    };
    return await this.getTrialScores.execute(scoresRequest);
  }
}
