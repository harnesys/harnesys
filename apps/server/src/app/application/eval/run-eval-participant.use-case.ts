import { Injectable } from '@harnesys/brix';
import type { EvalBenchSnapshot } from '@harnesys/contracts';
import { EvalInvalidState } from '../../domain/eval/eval.error.ts';
import { assertExperimentPlanCaps } from '../../domain/eval/eval-lab-policy.ts';
import {
  assertBenchNotArchived,
  assertCanRetryParticipant,
  assertCanRetryTrial,
  isEvalRunActive,
  latestRunOfParticipant,
  latestRunOfTrial,
} from '../../domain/eval/eval-policy.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import {
  resolveEffectiveRepeatCount,
  resolveEffectiveSuiteCases,
} from '../../domain/eval/eval-suite.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { EvalExperimentDispatcher } from './eval-experiment.dispatcher.ts';
import { EvalRunCoordinator } from './eval-run-coordinator.ts';
import {
  loadEvalAggregate,
  requireEvalParticipant,
  runStartRequestOf,
  toEvalBenchSnapshot,
} from './eval-snapshot.ts';
import { latestTrialOfParticipant, requireRunOfAggregate } from './eval-trial.helpers.ts';

export interface RunEvalParticipantRequest {
  orgId: string;
  benchId: string;
  participantId: string;
  principal: UserPrincipal;
}

@Injectable()
export class RunEvalParticipantUseCase {
  constructor(
    private readonly repository: EvalRepositoryPort,
    private readonly coordinator: EvalRunCoordinator,
    private readonly dispatcher: EvalExperimentDispatcher,
  ) {}

  async execute(request: RunEvalParticipantRequest): Promise<EvalBenchSnapshot> {
    const aggregate = await loadEvalAggregate(this.repository, request.orgId, request.benchId);
    assertBenchNotArchived(aggregate.bench);
    const participant = requireEvalParticipant(aggregate, request.participantId);
    const latest = latestRunOfParticipant(aggregate.runs, request.participantId);
    const active = aggregate.runs.find(
      (run) => run.participantId === participant.id && isEvalRunActive(run.status),
    );
    if (active !== undefined) {
      throw new EvalInvalidState('run_active', { runId: active.id, status: active.status });
    }
    if (latest === null) {
      const cases = resolveEffectiveSuiteCases(aggregate.bench.suite, aggregate.bench.prompt).map(
        (item) => ({
          id: item.id,
          ...(item.prompt === undefined ? {} : { prompt: item.prompt }),
          ...(item.turns === undefined ? {} : { turns: item.turns }),
        }),
      );
      const repeatCount = resolveEffectiveRepeatCount(
        aggregate.bench.suite,
        aggregate.bench.repeatCount,
      );
      assertExperimentPlanCaps({
        caseCount: cases.length,
        repeatCount,
        participantCount: 1,
        options: aggregate.bench.options,
        budget: aggregate.bench.budget,
      });
      await this.repository.createExperimentPlan(request.orgId, request.benchId, {
        now: new Date().toISOString(),
        cases,
        repeatCount,
        participantIds: [participant.id],
      });
      await this.dispatcher.dispatch(request.orgId, request.benchId, request.principal);
      const refreshed = await loadEvalAggregate(this.repository, request.orgId, request.benchId);
      return toEvalBenchSnapshot(refreshed);
    }
    assertCanRetryParticipant(aggregate.bench, latest);
    const trials = await this.repository.getTrials(request.orgId, request.benchId);
    const latestTrial =
      (latest?.trialId == null
        ? null
        : (trials.find((trial) => trial.id === latest.trialId) ?? null)) ??
      latestTrialOfParticipant(trials, participant.id);
    if (latestTrial === null) {
      const allocated = await this.repository.allocateAttempt(
        request.orgId,
        request.benchId,
        request.participantId,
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
    const latestTrialRun = latestRunOfTrial(aggregate.runs, latestTrial.id);
    assertCanRetryTrial(aggregate.bench, latestTrialRun);
    const allocated = await this.repository.allocateTrialAttempt(
      request.orgId,
      request.benchId,
      latestTrial.id,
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
