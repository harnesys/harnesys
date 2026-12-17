import { Injectable } from '@harnesys/brix';
import type { EvalBenchSnapshot } from '@harnesys/contracts';
import { UpdateEvalBenchBodySchema } from '@harnesys/contracts';
import { EvalValidation } from '../../domain/eval/eval.error.ts';
import { assertCanUpdateBench } from '../../domain/eval/eval-policy.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { loadEvalAggregate, toEvalBenchSnapshot } from './eval-snapshot.ts';

export interface UpdateEvalBenchRequest {
  orgId: string;
  benchId: string;
  principal: UserPrincipal;
  title?: string;
  prompt?: string;
}

@Injectable()
export class UpdateEvalBenchUseCase {
  constructor(private readonly repository: EvalRepositoryPort) {}

  async execute(request: UpdateEvalBenchRequest): Promise<EvalBenchSnapshot> {
    const parsed = UpdateEvalBenchBodySchema.safeParse({
      ...(request.title === undefined ? {} : { title: request.title }),
      ...(request.prompt === undefined ? {} : { prompt: request.prompt }),
    });
    if (!parsed.success) {
      throw new EvalValidation('invalid_bench_body', { issues: parsed.error.issues });
    }
    const aggregate = await loadEvalAggregate(this.repository, request.orgId, request.benchId);
    const runCount = aggregate.runs.length;
    assertCanUpdateBench(aggregate.bench, runCount, parsed.data);
    const updated = await this.repository.updateBench(request.orgId, request.benchId, {
      ...(parsed.data.title === undefined ? {} : { title: parsed.data.title }),
      ...(parsed.data.prompt === undefined ? {} : { prompt: parsed.data.prompt }),
      updatedAt: new Date().toISOString(),
    });
    return toEvalBenchSnapshot(updated);
  }
}
