import { Injectable } from '@harnesys/brix';
import { assertCanDeleteBench } from '../../domain/eval/eval-policy.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import { EvalRunCoordinator } from './eval-run-coordinator.ts';
import { loadEvalAggregate } from './eval-snapshot.ts';
import { EvalThreadLifecycleService } from './eval-thread-lifecycle.service.ts';

export interface DeleteEvalBenchRequest {
  orgId: string;
  benchId: string;
}

export interface DeleteEvalBenchResult {
  ok: true;
}

@Injectable()
export class DeleteEvalBenchUseCase {
  constructor(
    private readonly repository: EvalRepositoryPort,
    private readonly coordinator: EvalRunCoordinator,
    private readonly lifecycle: EvalThreadLifecycleService,
  ) {}

  async execute(request: DeleteEvalBenchRequest): Promise<DeleteEvalBenchResult> {
    const aggregate = await loadEvalAggregate(this.repository, request.orgId, request.benchId);
    assertCanDeleteBench(aggregate.bench);
    const threadIds = aggregate.runs.flatMap((run) =>
      run.threadId === null ? [] : [run.threadId],
    );
    await this.coordinator.cancelBenchRuns(request.orgId, request.benchId, 'user_cancel');
    await this.repository.deleteBench(request.orgId, request.benchId);
    await this.lifecycle.deleteBenchThreads(request.orgId, request.benchId, threadIds);
    return { ok: true };
  }
}
