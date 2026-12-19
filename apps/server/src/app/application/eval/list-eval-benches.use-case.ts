import { Injectable } from '@harnesys/brix';
import type { EvalBenchListResponse } from '@harnesys/contracts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';

export interface ListEvalBenchesRequest {
  orgId: string;
  includeArchived?: boolean;
}

@Injectable()
export class ListEvalBenchesUseCase {
  constructor(private readonly repository: EvalRepositoryPort) {}

  async execute(request: ListEvalBenchesRequest): Promise<EvalBenchListResponse> {
    return {
      items: await this.repository.listBenches(request.orgId, {
        includeArchived: request.includeArchived === true,
      }),
    };
  }
}
