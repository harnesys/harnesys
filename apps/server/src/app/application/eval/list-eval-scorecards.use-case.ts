import { Injectable } from '@harnesys/brix';
import type { EvalScorecardListQuery, EvalScorecardsResponse } from '@harnesys/contracts';
import { EvalScorecardRepositoryPort } from '../../domain/eval/eval-scorecard-repository.port.ts';

export interface ListEvalScorecardsRequest {
  orgId: string;
  filter?: EvalScorecardListQuery;
}

@Injectable()
export class ListEvalScorecardsUseCase {
  constructor(private readonly repository: EvalScorecardRepositoryPort) {}

  async execute(request: ListEvalScorecardsRequest): Promise<EvalScorecardsResponse> {
    const filter = request.filter;
    const rows = await this.repository.list(
      request.orgId,
      filter === undefined
        ? undefined
        : {
            ...(filter.agentId === undefined ? {} : { agentId: filter.agentId }),
            ...(filter.variantHash === undefined ? {} : { variantHash: filter.variantHash }),
            ...(filter.suiteKey === undefined ? {} : { suiteKey: filter.suiteKey }),
          },
    );
    return {
      items: rows.map(({ orgId: _orgId, scorecard: _scorecard, ...summary }) => summary),
    };
  }
}
