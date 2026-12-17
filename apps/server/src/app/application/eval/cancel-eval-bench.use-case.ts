import { Injectable } from '@harnesys/brix';
import type { EvalBenchSnapshot } from '@harnesys/contracts';
import { isEvalRunActive } from '../../domain/eval/eval-policy.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import { EvalRunCoordinator } from './eval-run-coordinator.ts';
import { loadEvalAggregate, toEvalBenchSnapshot } from './eval-snapshot.ts';

export interface CancelEvalBenchRequest {
  orgId: string;
  benchId: string;
}

@Injectable()
export class CancelEvalBenchUseCase {
  constructor(
    private readonly repository: EvalRepositoryPort,
    private readonly coordinator: EvalRunCoordinator,
  ) {}

  async execute(request: CancelEvalBenchRequest): Promise<EvalBenchSnapshot> {
    await loadEvalAggregate(this.repository, request.orgId, request.benchId);
    await this.repository.cancelQueuedRuns(
      request.orgId,
      request.benchId,
      null,
      'cancelled_by_user',
    );
    await this.coordinator.cancelBenchRuns(request.orgId, request.benchId, 'user_cancel');
    const afterCancel = await loadEvalAggregate(this.repository, request.orgId, request.benchId);
    const activeRuns = afterCancel.runs.filter((run) => isEvalRunActive(run.status));
    for (const run of activeRuns) {
      await this.coordinator.cancelStaleRun(request.orgId, run, 'user_cancel');
    }
    const refreshed = await loadEvalAggregate(this.repository, request.orgId, request.benchId);
    return toEvalBenchSnapshot(refreshed);
  }
}
