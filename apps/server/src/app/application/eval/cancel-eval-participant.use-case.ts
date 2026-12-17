import { Injectable } from '@harnesys/brix';
import type { EvalBenchSnapshot } from '@harnesys/contracts';
import { isEvalRunActive } from '../../domain/eval/eval-policy.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import { EvalRunCoordinator } from './eval-run-coordinator.ts';
import { loadEvalAggregate, requireEvalParticipant, toEvalBenchSnapshot } from './eval-snapshot.ts';

export interface CancelEvalParticipantRequest {
  orgId: string;
  benchId: string;
  participantId: string;
}

@Injectable()
export class CancelEvalParticipantUseCase {
  constructor(
    private readonly repository: EvalRepositoryPort,
    private readonly coordinator: EvalRunCoordinator,
  ) {}

  async execute(request: CancelEvalParticipantRequest): Promise<EvalBenchSnapshot> {
    const aggregate = await loadEvalAggregate(this.repository, request.orgId, request.benchId);
    requireEvalParticipant(aggregate, request.participantId);
    await this.repository.cancelQueuedRuns(
      request.orgId,
      request.benchId,
      { participantId: request.participantId },
      'cancelled_by_user',
    );
    const activeRuns = aggregate.runs.filter(
      (run) => run.participantId === request.participantId && isEvalRunActive(run.status),
    );
    for (const run of activeRuns) {
      await this.coordinator.cancelRun(request.orgId, run.id, 'user_cancel');
    }
    const stillActive = (
      await loadEvalAggregate(this.repository, request.orgId, request.benchId)
    ).runs.filter(
      (run) => activeRuns.some((active) => active.id === run.id) && isEvalRunActive(run.status),
    );
    for (const run of stillActive) {
      await this.coordinator.cancelStaleRun(request.orgId, run, 'user_cancel');
    }
    const refreshed = await loadEvalAggregate(this.repository, request.orgId, request.benchId);
    return toEvalBenchSnapshot(refreshed);
  }
}
