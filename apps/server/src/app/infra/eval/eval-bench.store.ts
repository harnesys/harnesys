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

  override createBench(orgId: string, input: CreateEvalBenchInput): Promise<EvalBenchAggregate> {
    return createEvalBench(this.deps, orgId, input);
  }

  override updateBench(
    orgId: string,
    benchId: string,
    input: UpdateEvalBenchInput,
  ): Promise<EvalBenchAggregate> {
    return updateEvalBench(this.deps, orgId, benchId, input);
  }

  override resetBench(orgId: string, benchId: string): Promise<EvalBenchAggregate> {
    return resetEvalBench(this.deps, orgId, benchId);
  }

  override addParticipant(
    orgId: string,
    benchId: string,
    input: AddEvalParticipantInput,
  ): Promise<EvalBenchAggregate> {
    return addEvalParticipant(this.deps, orgId, benchId, input);
  }

  override removeParticipant(
    orgId: string,
    benchId: string,
    participantId: string,
  ): Promise<EvalBenchAggregate> {
    return removeEvalParticipant(this.deps, orgId, benchId, participantId);
  }

  override updateParticipant(
    orgId: string,
    benchId: string,
    participantId: string,
    input: UpdateEvalParticipantInput,
  ): Promise<EvalBenchAggregate> {
    return updateEvalParticipant(this.deps, orgId, benchId, participantId, input);
  }

  override allocateAttempt(
    orgId: string,
    benchId: string,
    participantId: string,
  ): Promise<AllocateEvalAttemptResult> {
    return allocateEvalAttempt(this.deps, orgId, benchId, participantId);
  }

  override claimRun(orgId: string, runId: string, startedAt: string): Promise<EvalRun | null> {
    return claimEvalRun(this.deps, orgId, runId, startedAt);
  }

  override linkRun(orgId: string, runId: string, link: EvalRunLink): Promise<void> {
    return linkEvalRun(this.deps, orgId, runId, link);
  }

  override settleRun(
    orgId: string,
    runId: string,
    settlement: EvalRunSettlement,
  ): Promise<SettleEvalRunResult | null> {
    return settleEvalRun(this.deps, orgId, runId, settlement);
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

  override setVerdict(
    orgId: string,
    benchId: string,
    verdict: EvalVerdictInput,
  ): Promise<EvalBenchAggregate> {
    return setEvalVerdict(this.deps, orgId, benchId, verdict);
  }

  override deleteBench(orgId: string, benchId: string): Promise<void> {
    return deleteEvalBench(this.deps, orgId, benchId);
  }

  override async recoverOrphanRuns(orgId: string): Promise<number> {
    const outcome = await recoverEvalOrphanRuns(this.deps, orgId);
    this.publishFrames(orgId, outcome.frames);
    return outcome.settled;
  }

  override getTrials(orgId: string, benchId: string): Promise<EvalTrialRecord[]> {
    return getEvalTrials(this.deps, orgId, benchId);
  }

  override createExperimentPlan(
    orgId: string,
    benchId: string,
    input: CreateEvalExperimentPlanInput,
  ): Promise<CreateEvalExperimentPlanResult> {
    return createEvalExperimentPlan(this.deps, orgId, benchId, input);
  }

  override dispatchQueuedRun(
    orgId: string,
    benchId: string,
    input: DispatchQueuedEvalRunInput,
  ): Promise<DispatchedEvalRun | null> {
    return dispatchQueuedEvalRun(this.deps, orgId, benchId, input);
  }

  override async cancelQueuedRuns(
    orgId: string,
    benchId: string,
    filter: CancelEvalQueuedRunsFilter | null,
    code: EvalQueuedCancelCode,
  ): Promise<number> {
    const outcome = await cancelEvalQueuedRuns(this.deps, orgId, benchId, filter, code);
    this.publishFrames(orgId, outcome.frames);
    return outcome.count;
  }

  override allocateTrialAttempt(
    orgId: string,
    benchId: string,
    trialId: string,
  ): Promise<AllocateEvalTrialAttemptResult> {
    return allocateEvalTrialAttempt(this.deps, orgId, benchId, trialId);
  }

  override summarizeExperimentCost(
    orgId: string,
    benchId: string,
  ): Promise<EvalExperimentCostSummary> {
    return summarizeEvalExperimentCost(this.deps, orgId, benchId);
  }

  override markExperimentCostCapUnverified(orgId: string, benchId: string): Promise<void> {
    return this.deps.transactions.runInTransaction(
      orgId,
      async () => {
        await this.deps.provider.openOrg(orgId);
        await markExperimentCostUnverified(writeExecutorFor(orgId), orgId, benchId);
      },
      'eval mark cost cap unverified',
    );
  }

  private publishFrames(orgId: string, frames: readonly EvalEventFrame[]): void {
    for (const frame of frames) {
      try {
        this.hub?.publish(orgId, frame.benchId, frame);
      } catch {
        // hub publish failures never fail store transitions; replay reads DB
      }
    }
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
