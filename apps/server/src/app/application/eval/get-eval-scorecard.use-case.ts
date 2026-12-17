import { Injectable } from '@harnesys/brix';
import type { GetEvalScorecardResponse } from '@harnesys/contracts';
import { EvalScorecardNotFound } from '../../domain/eval/eval-lab.error.ts';
import { EvalScorecardRepositoryPort } from '../../domain/eval/eval-scorecard-repository.port.ts';

export interface GetEvalScorecardRequest {
  orgId: string;
  scorecardId: string;
}

@Injectable()
export class GetEvalScorecardUseCase {
  constructor(private readonly repository: EvalScorecardRepositoryPort) {}

  async execute(request: GetEvalScorecardRequest): Promise<GetEvalScorecardResponse> {
    const scorecard = await this.repository.get(request.orgId, request.scorecardId);
    if (scorecard === null) {
      throw new EvalScorecardNotFound(request.scorecardId);
    }
    return scorecard;
  }
}
