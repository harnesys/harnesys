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
}

export class WorkflowRunCoordinator {
  private readonly ownerId: string;
  private readonly logger: Logger;
  private readonly seenRuns = new Set<string>();
  private readonly budgetAsk: WorkflowBudgetAskService;
  private readonly transitions: WorkflowRunTransitions;

  constructor(
    private readonly deps: WorkflowRunCoordinatorDeps,
    @Inject(Logger) logger: Logger,
  ) {
    this.ownerId = `workflow-coordinator:${deps.clock.newId()}`;
    this.logger = logger.child('workflow-coordinator');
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

  async tickOrg(orgId: string, limit = 100): Promise<number> {
    const recoverable = await this.deps.runs.listRecoverable(orgId, limit);
    let processed = 0;
    for (const run of recoverable) {
      await this.tickRun(orgId, run.id);
      processed += 1;
    }
    return processed;
  }

  async tickRun(orgId: string, runId: string): Promise<WorkflowRunRecord | undefined> {
    const nowMs = this.deps.clock.nowMs();
    const nowIso = new Date(nowMs).toISOString();
    const initial = await this.deps.runs.find(orgId, runId);
    if (initial === undefined) {
      return undefined;
    }
    if (!isActiveForCoordinator(initial)) {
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
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    try {
      heartbeat = setInterval(() => {
        void this.deps.runs
          .renewLease({
            orgId,
            runId,
            owner: lease.owner,
            epoch: lease.epoch,
            expiresAt: new Date(this.deps.clock.nowMs() + LEASE_TTL_MS).toISOString(),
          })
          .catch(() => false);
      }, LEASE_RENEW_MS);
      await this.tickLeased(orgId, runId, lease);
      return await this.deps.runs.find(orgId, runId);
    } catch (error) {
      if (error instanceof WorkflowLeaseLostError) {
        this.logger.warn({ orgId, runId }, 'workflow coordinator lease lost during tick');
        return await this.deps.runs.find(orgId, runId);
      }
      this.logger.error(
        { orgId, runId, error: error instanceof Error ? error.message : String(error) },
        'workflow coordinator tick failed',
      );
      throw error;
    } finally {
      if (heartbeat !== undefined) {
        clearInterval(heartbeat);
      }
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

  private async tickLeased(
    orgId: string,
    runId: string,
    lease: { owner: string; epoch: number },
  ): Promise<void> {
    const run = await this.deps.runs.find(orgId, runId);
    if (run === undefined || !isActiveForCoordinator(run)) {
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
    );
    if (!this.seenRuns.has(run.id)) {
      this.seenRuns.add(run.id);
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
    run.status === 'waiting_capacity' ||
    run.status === 'paused'
  );
}
