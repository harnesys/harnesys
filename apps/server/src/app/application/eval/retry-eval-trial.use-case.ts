import { Injectable } from '@harnesys/brix';
import type { EvalBenchSnapshot } from '@harnesys/contracts';
import { EvalInvalidState, EvalValidation } from '../../domain/eval/eval.error.ts';
import {
  assertCanRetryTrial,
  isEvalRunActive,
  latestRunOfTrial,
} from '../../domain/eval/eval-policy.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { EvalExperimentDispatcher } from './eval-experiment.dispatcher.ts';
import { EvalRunCoordinator } from './eval-run-coordinator.ts';
import {
  loadEvalAggregate,
  requireEvalParticipant,
  runStartRequestOf,
  toEvalBenchSnapshot,
} from './eval-snapshot.ts';
import { requireRunOfAggregate } from './eval-trial.helpers.ts';

export interface RetryEvalTrialRequest {
  orgId: string;
  benchId: string;
  trialId: string;
  principal: UserPrincipal;
}

@Injectable()
export class RetryEvalTrialUseCase {
  constructor(
    private readonly repository: EvalRepositoryPort,
    private readonly dispatcher: EvalExperimentDispatcher,
    private readonly coordinator: EvalRunCoordinator,
  ) {}

  async execute(request: RetryEvalTrialRequest): Promise<EvalBenchSnapshot> {
    const aggregate = await loadEvalAggregate(this.repository, request.orgId, request.benchId);
    const trials = await this.repository.getTrials(request.orgId, request.benchId);
    const trial = trials.find((item) => item.id === request.trialId);
    if (trial === undefined) {
      throw new EvalValidation('trial_not_found', { trialId: request.trialId });
    }
    requireEvalParticipant(aggregate, trial.participantId);
    const latestTrialRun = latestRunOfTrial(aggregate.runs, trial.id);
    assertCanRetryTrial(aggregate.bench, latestTrialRun);
    const active = aggregate.runs.find(
      (run) => run.participantId === trial.participantId && isEvalRunActive(run.status),
    );
    if (active !== undefined) {
      throw new EvalInvalidState('run_active', { runId: active.id, status: active.status });
    }
    const allocated = await this.repository.allocateTrialAttempt(
      request.orgId,
      request.benchId,
      trial.id,
    );
    const run = requireRunOfAggregate(allocated.snapshot, allocated.runId);
    if (run.status === 'queued') {
      await this.dispatcher.dispatch(request.orgId, request.benchId, request.principal);
    } else {
      await this.coordinator.startRun(
        runStartRequestOf(allocated.snapshot, allocated.runId, request.principal),
      );
    }
    const refreshed = await loadEvalAggregate(this.repository, request.orgId, request.benchId);
    return toEvalBenchSnapshot(refreshed);
  }
}
