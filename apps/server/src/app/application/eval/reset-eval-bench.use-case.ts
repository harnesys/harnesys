import { Injectable } from '@harnesys/brix';
import type { EvalBenchSnapshot } from '@harnesys/contracts';
import { assertCanResetBench } from '../../domain/eval/eval-policy.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import { loadEvalAggregate, toEvalBenchSnapshot } from './eval-snapshot.ts';

export interface ResetEvalBenchRequest {
  orgId: string;
  benchId: string;
}

@Injectable()
export class ResetEvalBenchUseCase {
  constructor(private readonly repository: EvalRepositoryPort) {}

  async execute(request: ResetEvalBenchRequest): Promise<EvalBenchSnapshot> {
    const aggregate = await loadEvalAggregate(this.repository, request.orgId, request.benchId);
    assertCanResetBench(aggregate.bench);
    const updated = await this.repository.resetBench(request.orgId, request.benchId);
    return toEvalBenchSnapshot(updated);
  }
}
