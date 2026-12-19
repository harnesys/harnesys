import { Injectable } from '@harnesys/brix';
import type { EvalBenchSnapshot, EvalParticipantTarget } from '@harnesys/contracts';
import { AddEvalParticipantBodySchema } from '@harnesys/contracts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { EvalValidation } from '../../domain/eval/eval.error.ts';
import { EvalVariantRepositoryPort } from '../../domain/eval/eval-lab-repository.port.ts';
import { assertCanAddParticipant } from '../../domain/eval/eval-policy.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import { EvalRunnerPort } from '../../domain/eval/eval-runner.port.ts';
import {
  assertEvalParticipantTargetRunnable,
  resolveEvalParticipantLabel,
} from './eval-participant.helpers.ts';
import { loadEvalAggregate, toEvalBenchSnapshot } from './eval-snapshot.ts';

export interface AddEvalParticipantRequest {
  orgId: string;
  benchId: string;
  target: EvalParticipantTarget;
  label?: string;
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
    const parsed = AddEvalParticipantBodySchema.safeParse({
      target: request.target,
      ...(request.label === undefined ? {} : { label: request.label }),
    });
    if (!parsed.success) {
      throw new EvalValidation('invalid_participant_body', { issues: parsed.error.issues });
    }
    const aggregate = await loadEvalAggregate(this.repository, request.orgId, request.benchId);
    assertCanAddParticipant(aggregate.bench, aggregate.participants, parsed.data.target);
    const deps = { agents: this.agents, runner: this.runner, variants: this.variants };
    await assertEvalParticipantTargetRunnable(deps, request.orgId, parsed.data.target);
    const label =
      parsed.data.label ??
      (await resolveEvalParticipantLabel(deps, request.orgId, parsed.data.target));
    const updated = await this.repository.addParticipant(request.orgId, request.benchId, {
      id: crypto.randomUUID(),
      target: parsed.data.target,
      label,
      createdAt: new Date().toISOString(),
    });
    return toEvalBenchSnapshot(updated);
  }
}
