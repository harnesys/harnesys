import { Inject, Logger } from '@harnesys/brix';
import { WorkflowClockPort } from '../../../domain/workflow/run/workflow-clock.port.ts';
import type { WorkflowHumanTaskRepositoryPort } from '../../../domain/workflow/run/workflow-human-task-repository.port.ts';
import type { WorkflowRunRecord } from '../../../domain/workflow/run/workflow-run.ts';
import type { WorkflowRunKickPort } from '../../../domain/workflow/run/workflow-run-kick.port.ts';
import type { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';
import type { WorkflowRuntimeSettingsPort } from '../../../domain/workflow/run/workflow-runtime-settings.port.ts';
import type { WorkflowStepRepositoryPort } from '../../../domain/workflow/run/workflow-step-repository.port.ts';
import type { WorkflowRunCanceller } from '../control/workflow-run-canceller.ts';
import type { WorkflowHumanTaskService } from '../human/workflow-human-task.service.ts';
import { WorkflowBudgetAskService } from './workflow-budget-ask.service.ts';
import { WorkflowEventLogService } from './workflow-event-log.service.ts';
import { WorkflowExecutionSession, WorkflowLeaseLostError } from './workflow-execution.session.ts';
import type { WorkflowGraphRunner } from './workflow-graph-runner.ts';
import { type LoadedWorkflowSpec, WorkflowPlanLoader } from './workflow-plan-loader.ts';
import { WorkflowRunSettlementService } from './workflow-run-settlement.service.ts';
import { WorkflowRunTransitions } from './workflow-run-transitions.ts';

const LEASE_TTL_MS = 30_000;
const LEASE_RENEW_MS = 10_000;
const DEFAULT_SEEN_RUNS_MAX = 2_000;

interface RegistrableKicker {
  register(handler: (orgId: string, runId: string) => Promise<void>): void;
}

function isRegistrableKicker(
  kicker: WorkflowRunKickPort,
): kicker is WorkflowRunKickPort & RegistrableKicker {
  return 'register' in kicker && typeof kicker.register === 'function';
}

export interface WorkflowRunCoordinatorDeps {
  runs: WorkflowRunRepositoryPort;
  steps: WorkflowStepRepositoryPort;
  humanTasks: WorkflowHumanTaskRepositoryPort;
  humanTaskService: WorkflowHumanTaskService;
  events: WorkflowEventLogService;
  settlement: WorkflowRunSettlementService;
  plans: WorkflowPlanLoader;
  settings: WorkflowRuntimeSettingsPort;
  graphRunner: WorkflowGraphRunner;
  kicker: WorkflowRunKickPort;
  clock: WorkflowClockPort;
  canceller: WorkflowRunCanceller;
  leaseRenewMs?: number;
  seenRunsMax?: number;
}

export class WorkflowRunCoordinator {
  private readonly ownerId: string;
  private readonly logger: Logger;
  private readonly seenRuns = new Set<string>();
  private readonly leaseRenewMs: number;
  private readonly seenRunsMax: number;
  private readonly budgetAsk: WorkflowBudgetAskService;
  private readonly transitions: WorkflowRunTransitions;

  constructor(
    private readonly deps: WorkflowRunCoordinatorDeps,
    @Inject(Logger) logger: Logger,
  ) {
    this.ownerId = `workflow-coordinator:${deps.clock.newId()}`;
    this.logger = logger.child('workflow-coordinator');
    this.leaseRenewMs = Math.max(1, deps.leaseRenewMs ?? LEASE_RENEW_MS);
    this.seenRunsMax = Math.max(1, deps.seenRunsMax ?? DEFAULT_SEEN_RUNS_MAX);
    this.budgetAsk = new WorkflowBudgetAskService({
      humanTasks: deps.humanTasks,
      humanTaskService: deps.humanTaskService,
      settlement: deps.settlement,
    });
    this.transitions = new WorkflowRunTransitions({
      settlement: deps.settlement,
      budgetAsk: this.budgetAsk,
      canceller: deps.canceller,
    });
    if (isRegistrableKicker(deps.kicker)) {
      deps.kicker.register(async (orgId, runId) => {
        await this.tickRun(orgId, runId);
      });
    }
  }

  private markSeenRun(runId: string): boolean {
    const alreadySeen = this.seenRuns.has(runId);
    if (alreadySeen) {
      this.seenRuns.delete(runId);
      this.seenRuns.add(runId);
      return false;
    }
    this.seenRuns.add(runId);
    while (this.seenRuns.size > this.seenRunsMax) {
      const oldest = this.seenRuns.values().next().value;
      if (oldest === undefined) {
        break;
      }
      this.seenRuns.delete(oldest);
    }
    return true;
  }

  async tickOrg(orgId: string, limit = 100): Promise<number> {
    const recoverable = await this.deps.runs.listRecoverable(orgId, limit);
    let processed = 0;
    for (const run of recoverable) {
      await this.tickRun(orgId, run.id);
      processed += 1;
    }
    return processed;
  }

  private startLeaseHeartbeat(
    orgId: string,
    runId: string,
    lease: { owner: string; epoch: number },
    leaseAbort: AbortController,
  ): ReturnType<typeof setInterval> {
    let renewing = false;
    return setInterval(() => {
      if (renewing || leaseAbort.signal.aborted) {
        return;
      }
      renewing = true;
      void this.deps.runs
        .renewLease({
          orgId,
          runId,
          owner: lease.owner,
          epoch: lease.epoch,
          expiresAt: new Date(this.deps.clock.nowMs() + LEASE_TTL_MS).toISOString(),
        })
        .then((renewed) => {
          if (!renewed) {
            this.logger.warn({ orgId, runId }, 'workflow coordinator lease renewal returned false');
            leaseAbort.abort(new WorkflowLeaseLostError(runId));
          }
        })
        .catch(() => false)
        .finally(() => {
          renewing = false;
        });
    }, this.leaseRenewMs);
  }

  private async loadAndPruneSeen(
    orgId: string,
    runId: string,
  ): Promise<WorkflowRunRecord | undefined> {
    const updated = await this.deps.runs.find(orgId, runId);
    if (updated === undefined || !isActiveForCoordinator(updated)) {
      this.seenRuns.delete(runId);
    }
    return updated;
  }

  async tickRun(orgId: string, runId: string): Promise<WorkflowRunRecord | undefined> {
    const nowMs = this.deps.clock.nowMs();
    const nowIso = new Date(nowMs).toISOString();
    const initial = await this.loadAndPruneSeen(orgId, runId);
    if (initial === undefined || !isActiveForCoordinator(initial)) {
      return initial;
    }
    const claim = await this.deps.runs.claimLease({
      orgId,
      runId,
      owner: this.ownerId,
      now: nowIso,
      expiresAt: new Date(nowMs + LEASE_TTL_MS).toISOString(),
    });
    if (!claim.claimed) {
      return initial;
    }
    const lease = { owner: this.ownerId, epoch: claim.leaseEpoch };
    const leaseAbort = new AbortController();
    const heartbeat = this.startLeaseHeartbeat(orgId, runId, lease, leaseAbort);
    try {
      await this.runWithLeaseAbort(orgId, runId, lease, leaseAbort.signal);
      return await this.loadAndPruneSeen(orgId, runId);
    } catch (error) {
      if (error instanceof WorkflowLeaseLostError) {
        this.logger.warn({ orgId, runId }, 'workflow coordinator lease lost during tick');
        return await this.loadAndPruneSeen(orgId, runId);
      }
      this.logger.error(
        { orgId, runId, error: error instanceof Error ? error.message : String(error) },
        'workflow coordinator tick failed',
      );
      throw error;
    } finally {
      clearInterval(heartbeat);
      await this.deps.runs
        .releaseLease({
          orgId,
          runId,
          owner: lease.owner,
          epoch: lease.epoch,
          releasedAt: new Date(this.deps.clock.nowMs()).toISOString(),
        })
        .catch(() => false);
    }
  }

  private async runWithLeaseAbort(
    orgId: string,
    runId: string,
    lease: { owner: string; epoch: number },
    signal: AbortSignal,
  ): Promise<void> {
    const tickPromise = this.tickLeased(orgId, runId, lease, signal);
    if (signal.aborted) {
      void tickPromise.catch(() => {});
      throw new WorkflowLeaseLostError(runId);
    }
    let onAbort: (() => void) | undefined;
    const abortPromise = new Promise<never>((_resolve, reject) => {
      onAbort = () => {
        void tickPromise.catch(() => {});
        reject(new WorkflowLeaseLostError(runId));
      };
      signal.addEventListener('abort', onAbort, { once: true });
    });
    try {
      await Promise.race([tickPromise, abortPromise]);
    } finally {
      if (onAbort !== undefined) {
        signal.removeEventListener('abort', onAbort);
      }
    }
  }

  private async tickLeased(
    orgId: string,
    runId: string,
    lease: { owner: string; epoch: number },
    leaseSignal: AbortSignal,
  ): Promise<void> {
    const run = await this.deps.runs.find(orgId, runId);
    if (run === undefined || !isActiveForCoordinator(run)) {
      this.seenRuns.delete(runId);
      return;
    }
    let loaded: LoadedWorkflowSpec;
    try {
      loaded = await this.deps.plans.loadSpec(run);
    } catch (error) {
      await this.deps.settlement.settle({
        orgId,
        runId,
        status: 'failed',
        outcome: 'failed',
        stopReason: 'step-error',
        error: {
          code: 'internal_error',
          message: error instanceof Error ? error.message : String(error),
        },
        lease,
      });
      this.seenRuns.delete(runId);
      return;
    }
    const settings = await this.deps.settings.load(orgId);
    const initialSteps = await this.deps.steps.listByRun(runId, orgId);
    const session = new WorkflowExecutionSession(
      run,
      loaded.spec,
      loaded.plan,
      settings,
      this.deps.runs,
      this.deps.steps,
      this.deps.events,
      this.deps.clock,
      initialSteps,
      lease,
      leaseSignal,
    );
    if (this.markSeenRun(run.id)) {
      if (run.startedAt !== null) {
        await session.record('run.recovered', {
          status: run.status,
          leaseEpoch: lease.epoch,
          at: session.nowIso(),
        });
        session.emitRun('updated');
      }
    }
    const askState = await this.budgetAsk.resolvePendingAsk(session, lease);
    if (askState !== 'continue') {
      return;
    }
    const result = await this.deps.graphRunner.runGraph({
      session,
      graph: loaded.plan.graph,
      scopePrefix: loaded.plan.graph.pathPrefix,
      expressionContext: session.buildContext(loaded.plan.graph.pathPrefix),
    });
    await this.transitions.handleGraphResult({ session, spec: loaded.spec, result, lease });
  }
}

function isActiveForCoordinator(run: WorkflowRunRecord): boolean {
  return (
    run.status === 'queued' ||
    run.status === 'running' ||
    run.status === 'waiting' ||
    run.status === 'waiting_capacity'
  );
}
