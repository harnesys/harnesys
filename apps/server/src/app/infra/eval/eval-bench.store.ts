import { Injectable } from '@harnesys/brix';
import type {
  AddEvalParticipantInput,
  AllocateEvalAttemptResult,
  AllocateEvalTrialAttemptResult,
  CancelEvalQueuedRunsFilter,
  CreateEvalBenchInput,
  CreateEvalExperimentPlanInput,
  CreateEvalExperimentPlanResult,
  DispatchedEvalRun,
  DispatchQueuedEvalRunInput,
  EvalBenchAggregate,
  EvalBenchSummaryRecord,
  EvalExperimentCostSummary,
  EvalQueuedCancelCode,
  EvalRun,
  EvalTrialRecord,
  EvalVerdictInput,
  SettleEvalRunResult,
  UpdateEvalBenchInput,
  UpdateEvalParticipantInput,
} from '../../domain/eval/eval-bench.ts';
import { publishEvalBenchChange, publishEvalFrames } from '../../domain/eval/eval-bench-change.ts';
import { EvalEventHubPort } from '../../domain/eval/eval-event-hub.port.ts';
import type {
  AppendEvalEventInput,
  EvalEventFrame,
  EvalRunSettlement,
} from '../../domain/eval/eval-events.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import type { EvalRunLink } from '../../domain/eval/eval-runner.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type { OrgExecutor } from '../org-sqlite/org-executor.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { lockRow } from '../persistence/org-sql.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import {
  createEvalBench,
  deleteEvalBench,
  resetEvalBench,
  setEvalVerdict,
  updateEvalBench,
} from './eval-bench.store.bench.ts';
import { markExperimentCostUnverified } from './eval-bench.store.budget.ts';
import {
  cancelEvalQueuedRuns,
  dispatchQueuedEvalRun,
  summarizeEvalExperimentCost,
} from './eval-bench.store.dispatch.ts';
import {
  addEvalParticipant,
  removeEvalParticipant,
  updateEvalParticipant,
} from './eval-bench.store.participants.ts';
import type { EvalStoreDeps } from './eval-bench.store.queries.ts';
import {
  appendEvalEvent,
  getEvalBenchAggregate,
  listEvalBenches,
  listEvalEventsAfter,
} from './eval-bench.store.read.ts';
import { recoverEvalOrphanRuns } from './eval-bench.store.recovery.ts';
import {
  allocateEvalAttempt,
  claimEvalRun,
  linkEvalRun,
  settleEvalRun,
} from './eval-bench.store.runs.ts';
import {
  allocateEvalTrialAttempt,
  createEvalExperimentPlan,
  getEvalTrials,
} from './eval-bench.store.trials.ts';

@Injectable()
export class EvalBenchStore extends EvalRepositoryPort {
  private readonly deps: EvalStoreDeps;

  constructor(
    provider: PersistenceProvider,
    transactions: OrgTransactionPort,
    private readonly hub?: EvalEventHubPort,
  ) {
    super();
    this.deps = {
      provider,
      transactions,
      lockBench: (executor, session, orgId, benchId) =>
        this.lockBench(executor, session, orgId, benchId),
    };
  }

  override listBenches(orgId: string): Promise<EvalBenchSummaryRecord[]> {
    return listEvalBenches(this.deps, orgId);
  }

  override getBenchAggregate(orgId: string, benchId: string): Promise<EvalBenchAggregate | null> {
    return getEvalBenchAggregate(this.deps, orgId, benchId);
  }

  override async createBench(
    orgId: string,
    input: CreateEvalBenchInput,
  ): Promise<EvalBenchAggregate> {
    const result = await createEvalBench(this.deps, orgId, input);
    publishEvalBenchChange(this.hub, orgId, input.id, 'bench.updated');
    return result;
  }

  override async updateBench(
    orgId: string,
    benchId: string,
    input: UpdateEvalBenchInput,
  ): Promise<EvalBenchAggregate> {
    const result = await updateEvalBench(this.deps, orgId, benchId, input);
    publishEvalBenchChange(this.hub, orgId, benchId, 'bench.updated');
    return result;
  }

  override async resetBench(orgId: string, benchId: string): Promise<EvalBenchAggregate> {
    const result = await resetEvalBench(this.deps, orgId, benchId);
    publishEvalBenchChange(this.hub, orgId, benchId, 'bench.reset');
    return result;
  }

  override async addParticipant(
    orgId: string,
    benchId: string,
    input: AddEvalParticipantInput,
  ): Promise<EvalBenchAggregate> {
    const result = await addEvalParticipant(this.deps, orgId, benchId, input);
    publishEvalBenchChange(this.hub, orgId, benchId, 'participant.updated', {
      participantId: input.id,
    });
    return result;
  }

  override async removeParticipant(
    orgId: string,
    benchId: string,
    participantId: string,
  ): Promise<EvalBenchAggregate> {
    const result = await removeEvalParticipant(this.deps, orgId, benchId, participantId);
    publishEvalBenchChange(this.hub, orgId, benchId, 'participant.updated', { participantId });
    return result;
  }

  override async updateParticipant(
    orgId: string,
    benchId: string,
    participantId: string,
    input: UpdateEvalParticipantInput,
  ): Promise<EvalBenchAggregate> {
    const result = await updateEvalParticipant(this.deps, orgId, benchId, participantId, input);
    publishEvalBenchChange(this.hub, orgId, benchId, 'participant.updated', { participantId });
    return result;
  }

  override async allocateAttempt(
    orgId: string,
    benchId: string,
    participantId: string,
  ): Promise<AllocateEvalAttemptResult> {
    const result = await allocateEvalAttempt(this.deps, orgId, benchId, participantId);
    publishEvalBenchChange(this.hub, orgId, benchId, 'run.updated', {
      participantId,
      runId: result.runId,
    });
    return result;
  }

  override async claimRun(
    orgId: string,
    runId: string,
    startedAt: string,
  ): Promise<EvalRun | null> {
    const result = await claimEvalRun(this.deps, orgId, runId, startedAt);
    if (result !== null) {
      publishEvalBenchChange(this.hub, orgId, result.benchId, 'run.updated', {
        participantId: result.participantId,
        runId: result.id,
        ...(result.trialId === null ? {} : { trialId: result.trialId }),
      });
    }
    return result;
  }

  override async linkRun(orgId: string, runId: string, link: EvalRunLink): Promise<void> {
    const benchId = await linkEvalRun(this.deps, orgId, runId, link);
    if (benchId !== null) {
      publishEvalBenchChange(this.hub, orgId, benchId, 'run.updated', { runId });
    }
  }

  override async settleRun(
    orgId: string,
    runId: string,
    settlement: EvalRunSettlement,
  ): Promise<SettleEvalRunResult | null> {
    const result = await settleEvalRun(this.deps, orgId, runId, settlement);
    if (result !== null) {
      publishEvalBenchChange(this.hub, orgId, result.run.benchId, 'run.updated', {
        participantId: result.run.participantId,
        runId: result.run.id,
        ...(result.run.trialId === null ? {} : { trialId: result.run.trialId }),
      });
    }
    return result;
  }

  override appendEvent(
    orgId: string,
    benchId: string,
    input: AppendEvalEventInput,
  ): Promise<EvalEventFrame> {
    return appendEvalEvent(this.deps, orgId, benchId, input);
  }

  override listEventsAfter(
    orgId: string,
    benchId: string,
    afterSeq: number,
    limit: number,
  ): Promise<EvalEventFrame[]> {
    return listEvalEventsAfter(this.deps, orgId, benchId, afterSeq, limit);
  }

  override async setVerdict(
    orgId: string,
    benchId: string,
    verdict: EvalVerdictInput,
  ): Promise<EvalBenchAggregate> {
    const result = await setEvalVerdict(this.deps, orgId, benchId, verdict);
    publishEvalBenchChange(this.hub, orgId, benchId, 'verdict.updated');
    return result;
  }

  override async deleteBench(orgId: string, benchId: string): Promise<void> {
    await deleteEvalBench(this.deps, orgId, benchId);
    publishEvalBenchChange(this.hub, orgId, benchId, 'bench.deleted');
  }

  override async recoverOrphanRuns(orgId: string): Promise<number> {
    const outcome = await recoverEvalOrphanRuns(this.deps, orgId);
    publishEvalFrames(this.hub, orgId, outcome.frames);
    for (const benchId of new Set(outcome.frames.map((frame) => frame.benchId))) {
      publishEvalBenchChange(this.hub, orgId, benchId, 'run.updated');
    }
    return outcome.settled;
  }

  override getTrials(orgId: string, benchId: string): Promise<EvalTrialRecord[]> {
    return getEvalTrials(this.deps, orgId, benchId);
  }

  override async createExperimentPlan(
    orgId: string,
    benchId: string,
    input: CreateEvalExperimentPlanInput,
  ): Promise<CreateEvalExperimentPlanResult> {
    const result = await createEvalExperimentPlan(this.deps, orgId, benchId, input);
    if (result.runIds.length > 0) {
      publishEvalBenchChange(this.hub, orgId, benchId, 'bench.updated');
    }
    return result;
  }

  override async dispatchQueuedRun(
    orgId: string,
    benchId: string,
    input: DispatchQueuedEvalRunInput,
  ): Promise<DispatchedEvalRun | null> {
    const result = await dispatchQueuedEvalRun(this.deps, orgId, benchId, input);
    if (result !== null) {
      publishEvalBenchChange(this.hub, orgId, benchId, 'run.updated', {
        runId: result.runId,
        trialId: result.trialId,
      });
    }
    return result;
  }

  override async cancelQueuedRuns(
    orgId: string,
    benchId: string,
    filter: CancelEvalQueuedRunsFilter | null,
    code: EvalQueuedCancelCode,
  ): Promise<number> {
    const outcome = await cancelEvalQueuedRuns(this.deps, orgId, benchId, filter, code);
    publishEvalFrames(this.hub, orgId, outcome.frames);
    if (outcome.count > 0) {
      publishEvalBenchChange(this.hub, orgId, benchId, 'run.updated');
    }
    return outcome.count;
  }

  override async allocateTrialAttempt(
    orgId: string,
    benchId: string,
    trialId: string,
  ): Promise<AllocateEvalTrialAttemptResult> {
    const result = await allocateEvalTrialAttempt(this.deps, orgId, benchId, trialId);
    const run = result.snapshot.runs.find((item) => item.id === result.runId);
    publishEvalBenchChange(this.hub, orgId, benchId, 'run.updated', {
      runId: result.runId,
      trialId,
      ...(run === undefined ? {} : { participantId: run.participantId }),
    });
    return result;
  }

  override summarizeExperimentCost(
    orgId: string,
    benchId: string,
  ): Promise<EvalExperimentCostSummary> {
    return summarizeEvalExperimentCost(this.deps, orgId, benchId);
  }

  override async markExperimentCostCapUnverified(orgId: string, benchId: string): Promise<void> {
    await this.deps.transactions.runInTransaction(
      orgId,
      async () => {
        await this.deps.provider.openOrg(orgId);
        await markExperimentCostUnverified(writeExecutorFor(orgId), orgId, benchId);
      },
      'eval mark cost cap unverified',
    );
    publishEvalBenchChange(this.hub, orgId, benchId, 'bench.updated');
  }

  private async lockBench(
    executor: OrgExecutor,
    session: OrgSession,
    orgId: string,
    benchId: string,
  ): Promise<boolean> {
    const row = await lockRow(
      executor
        .selectFrom('eval_benches')
        .select('id')
        .where('org_id', '=', orgId)
        .where('id', '=', benchId),
      session,
    ).executeTakeFirst();
    return row !== undefined;
  }
}
