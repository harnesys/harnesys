import { Injectable } from '@harnesys/brix';
import type { EvalBenchSnapshot } from '@harnesys/contracts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import { loadEvalAggregate, toEvalBenchSnapshot } from './eval-snapshot.ts';

export interface GetEvalBenchRequest {
  orgId: string;
  benchId: string;
}

@Injectable()
export class GetEvalBenchUseCase {
  constructor(private readonly repository: EvalRepositoryPort) {}

  async execute(request: GetEvalBenchRequest): Promise<EvalBenchSnapshot> {
    const aggregate = await loadEvalAggregate(this.repository, request.orgId, request.benchId);
    return toEvalBenchSnapshot(aggregate);
  }
}
