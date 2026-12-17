import { Injectable } from '@harnesys/brix';
import type { EvalBenchSnapshot } from '@harnesys/contracts';
import { assertCanRemoveParticipant } from '../../domain/eval/eval-policy.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import { loadEvalAggregate, requireEvalParticipant, toEvalBenchSnapshot } from './eval-snapshot.ts';

export interface RemoveEvalParticipantRequest {
  orgId: string;
  benchId: string;
  participantId: string;
}

@Injectable()
export class RemoveEvalParticipantUseCase {
  constructor(private readonly repository: EvalRepositoryPort) {}

  async execute(request: RemoveEvalParticipantRequest): Promise<EvalBenchSnapshot> {
    const aggregate = await loadEvalAggregate(this.repository, request.orgId, request.benchId);
    const participant = requireEvalParticipant(aggregate, request.participantId);
    const runCount = aggregate.runs.filter(
      (run) => run.participantId === request.participantId,
    ).length;
    assertCanRemoveParticipant(aggregate.bench, participant, runCount);
    const updated = await this.repository.removeParticipant(
      request.orgId,
      request.benchId,
      request.participantId,
    );
    return toEvalBenchSnapshot(updated);
  }
}
