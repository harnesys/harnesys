import { Injectable } from '@harnesys/brix';
import type { GradeEvalTrialResponse } from '@harnesys/contracts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { type EvalGradeTrialResult, EvalGradingService } from './eval-grading.service.ts';
import { loadEvalAggregate } from './eval-snapshot.ts';

export interface GradeEvalTrialRequest {
  orgId: string;
  benchId: string;
  trialId?: string;
  principal?: UserPrincipal;
}

@Injectable()
export class GradeEvalTrialUseCase {
  constructor(
    private readonly repository: EvalRepositoryPort,
    private readonly grading: EvalGradingService,
  ) {}

  async execute(request: GradeEvalTrialRequest): Promise<GradeEvalTrialResponse> {
    await loadEvalAggregate(this.repository, request.orgId, request.benchId);
    const trialIds =
      request.trialId === undefined
        ? (await this.repository.getTrials(request.orgId, request.benchId)).map((trial) => trial.id)
        : [request.trialId];
    const results: EvalGradeTrialResult[] = [];
    for (const trialId of trialIds) {
      results.push(
        await this.grading.gradeTrial({
          orgId: request.orgId,
          benchId: request.benchId,
          trialId,
        }),
      );
    }
    const gradedCount = results.filter((result) => result.graded).length;
    return {
      benchId: request.benchId,
      gradedCount,
      skippedCount: results.length - gradedCount,
      results,
    };
  }
}
