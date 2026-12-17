import { Injectable } from '@harnesys/brix';
import type { EvalBenchSnapshot, EvalParticipantTarget } from '@harnesys/contracts';
import { AddEvalParticipantBodySchema } from '@harnesys/contracts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { EvalValidation } from '../../domain/eval/eval.error.ts';
import { EvalVariantRepositoryPort } from '../../domain/eval/eval-lab-repository.port.ts';
import { assertCanAddParticipant } from '../../domain/eval/eval-policy.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import { EvalRunnerPort } from '../../domain/eval/eval-runner.port.ts';
import { resolveEvalParticipantLabel } from './eval-participant.helpers.ts';
import { loadEvalAggregate, toEvalBenchSnapshot } from './eval-snapshot.ts';

export interface AddEvalParticipantRequest {
  orgId: string;
  benchId: string;
  target: EvalParticipantTarget;
}

@Injectable()
export class AddEvalParticipantUseCase {
  constructor(
    private readonly repository: EvalRepositoryPort,
    private readonly agents: AgentRegistryPort,
    private readonly runner: EvalRunnerPort,
    private readonly variants: EvalVariantRepositoryPort,
  ) {}

  async execute(request: AddEvalParticipantRequest): Promise<EvalBenchSnapshot> {
    const parsed = AddEvalParticipantBodySchema.safeParse({ target: request.target });
    if (!parsed.success) {
      throw new EvalValidation('invalid_participant_body', { issues: parsed.error.issues });
    }
    const aggregate = await loadEvalAggregate(this.repository, request.orgId, request.benchId);
    assertCanAddParticipant(aggregate.bench, aggregate.participants, parsed.data.target);
    const label = await resolveEvalParticipantLabel(
      { agents: this.agents, runner: this.runner, variants: this.variants },
      request.orgId,
      parsed.data.target,
    );
    const updated = await this.repository.addParticipant(request.orgId, request.benchId, {
      id: crypto.randomUUID(),
      target: parsed.data.target,
      label,
      createdAt: new Date().toISOString(),
    });
    return toEvalBenchSnapshot(updated);
  }
}
