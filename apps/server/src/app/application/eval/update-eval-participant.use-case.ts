import { Injectable } from '@harnesys/brix';
import type { EvalBenchSnapshot, EvalParticipantTarget } from '@harnesys/contracts';
import { UpdateEvalParticipantBodySchema } from '@harnesys/contracts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { EvalValidation } from '../../domain/eval/eval.error.ts';
import { EvalVariantRepositoryPort } from '../../domain/eval/eval-lab-repository.port.ts';
import { assertCanUpdateParticipant } from '../../domain/eval/eval-policy.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import { EvalRunnerPort } from '../../domain/eval/eval-runner.port.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import {
  assertEvalParticipantTargetRunnable,
  resolveEvalParticipantLabel,
} from './eval-participant.helpers.ts';
import { loadEvalAggregate, requireEvalParticipant, toEvalBenchSnapshot } from './eval-snapshot.ts';

export interface UpdateEvalParticipantRequest {
  orgId: string;
  benchId: string;
  participantId: string;
  principal: UserPrincipal;
  target: EvalParticipantTarget;
  label?: string;
}

@Injectable()
export class UpdateEvalParticipantUseCase {
  constructor(
    private readonly repository: EvalRepositoryPort,
    private readonly agents: AgentRegistryPort,
    private readonly runner: EvalRunnerPort,
    private readonly variants: EvalVariantRepositoryPort,
  ) {}

  async execute(request: UpdateEvalParticipantRequest): Promise<EvalBenchSnapshot> {
    const parsed = UpdateEvalParticipantBodySchema.safeParse({
      target: request.target,
      ...(request.label === undefined ? {} : { label: request.label }),
    });
    if (!parsed.success) {
      throw new EvalValidation('invalid_participant_body', { issues: parsed.error.issues });
    }
    const aggregate = await loadEvalAggregate(this.repository, request.orgId, request.benchId);
    const participant = requireEvalParticipant(aggregate, request.participantId);
    const runCount = aggregate.runs.filter(
      (run) => run.participantId === request.participantId,
    ).length;
    assertCanUpdateParticipant(aggregate.bench, participant, runCount, parsed.data.target);
    const deps = { agents: this.agents, runner: this.runner, variants: this.variants };
    await assertEvalParticipantTargetRunnable(deps, request.orgId, parsed.data.target);
    const label =
      parsed.data.label ??
      (await resolveEvalParticipantLabel(deps, request.orgId, parsed.data.target));
    const updated = await this.repository.updateParticipant(
      request.orgId,
      request.benchId,
      request.participantId,
      { target: parsed.data.target, label },
    );
    return toEvalBenchSnapshot(updated);
  }
}
