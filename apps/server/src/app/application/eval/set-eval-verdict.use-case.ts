import { Injectable } from '@harnesys/brix';
import type { EvalBenchSnapshot, EvalVerdictOutcome } from '@harnesys/contracts';
import { SetEvalVerdictBodySchema } from '@harnesys/contracts';
import { EvalValidation } from '../../domain/eval/eval.error.ts';
import {
  assertCanSetVerdict,
  assertVerdictValid,
  latestRunsByParticipant,
} from '../../domain/eval/eval-policy.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import { loadEvalAggregate, toEvalBenchSnapshot } from './eval-snapshot.ts';

export interface SetEvalVerdictRequest {
  orgId: string;
  benchId: string;
  outcome: EvalVerdictOutcome;
  winnerParticipantId: string | null;
  notes: string;
}

@Injectable()
export class SetEvalVerdictUseCase {
  constructor(private readonly repository: EvalRepositoryPort) {}

  async execute(request: SetEvalVerdictRequest): Promise<EvalBenchSnapshot> {
    const parsed = SetEvalVerdictBodySchema.safeParse({
      outcome: request.outcome,
      winnerParticipantId: request.winnerParticipantId,
      notes: request.notes,
    });
    if (!parsed.success) {
      throw new EvalValidation('invalid_verdict_body', { issues: parsed.error.issues });
    }
    const aggregate = await loadEvalAggregate(this.repository, request.orgId, request.benchId);
    assertCanSetVerdict(aggregate.bench);
    const draft = {
      outcome: parsed.data.outcome,
      winnerParticipantId: parsed.data.winnerParticipantId ?? null,
      notes: parsed.data.notes,
    };
    const participantIds = aggregate.participants.map((participant) => participant.id);
    assertVerdictValid(
      draft,
      participantIds,
      latestRunsByParticipant(aggregate.participants, aggregate.runs),
    );
    const updated = await this.repository.setVerdict(request.orgId, request.benchId, {
      ...draft,
      updatedAt: new Date().toISOString(),
    });
    return toEvalBenchSnapshot(updated);
  }
}
