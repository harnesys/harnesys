import { Injectable } from '@harnesys/brix';
import type { EvalBenchSnapshot } from '@harnesys/contracts';
import { assertExperimentPlanCaps } from '../../domain/eval/eval-lab-policy.ts';
import { assertCanStartBench } from '../../domain/eval/eval-policy.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import {
  resolveEffectiveRepeatCount,
  resolveEffectiveSuiteCases,
} from '../../domain/eval/eval-suite.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { EvalExperimentDispatcher } from './eval-experiment.dispatcher.ts';
import { loadEvalAggregate, toEvalBenchSnapshot } from './eval-snapshot.ts';

export interface StartEvalBenchRequest {
  orgId: string;
  benchId: string;
  principal: UserPrincipal;
  rerun?: boolean;
}

@Injectable()
export class StartEvalBenchUseCase {
  constructor(
    private readonly repository: EvalRepositoryPort,
    private readonly dispatcher: EvalExperimentDispatcher,
  ) {}

  async execute(request: StartEvalBenchRequest): Promise<EvalBenchSnapshot> {
    const aggregate = await loadEvalAggregate(this.repository, request.orgId, request.benchId);
    const { bench, participants } = aggregate;
    assertCanStartBench(bench, participants);
    const cases = resolveEffectiveSuiteCases(bench.suite, bench.prompt).map((item) => ({
      id: item.id,
      ...(item.prompt === undefined ? {} : { prompt: item.prompt }),
      ...(item.turns === undefined ? {} : { turns: item.turns }),
    }));
    const repeatCount = resolveEffectiveRepeatCount(bench.suite, bench.repeatCount);
    assertExperimentPlanCaps({
      caseCount: cases.length,
      repeatCount,
      participantCount: participants.length,
      options: bench.options,
      budget: bench.budget,
    });
    const rerun = request.rerun === true;
    const participantIds = rerun
      ? participants.map((participant) => participant.id)
      : participants
          .filter(
            (participant) =>
              !aggregate.runs.some(
                (run) =>
                  run.participantId === participant.id &&
                  (run.trialId === null || run.trialId === undefined),
              ),
          )
          .map((participant) => participant.id);
    if (participantIds.length === 0) {
      return toEvalBenchSnapshot(aggregate);
    }
    await this.repository.createExperimentPlan(request.orgId, request.benchId, {
      now: new Date().toISOString(),
      cases,
      repeatCount,
      participantIds,
      ...(rerun ? { rerun: true } : {}),
    });
    await this.dispatcher.dispatch(request.orgId, request.benchId, request.principal);
    const refreshed = await loadEvalAggregate(this.repository, request.orgId, request.benchId);
    return toEvalBenchSnapshot(refreshed);
  }
}
