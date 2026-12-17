import { Inject, Injectable, Logger, type ModuleDestroyHook } from '@harnesys/brix';
import type { EvalExperimentOptions } from '@harnesys/contracts';
import type { EvalBenchAggregate } from '../../domain/eval/eval-bench.ts';
import { EVAL_LAB_MAX_CONCURRENCY } from '../../domain/eval/eval-lab-policy.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { EvalRunCoordinator } from './eval-run-coordinator.ts';
import type { EvalRunSettledEvent } from './eval-run-settled.ts';
import { runStartRequestOf } from './eval-snapshot.ts';

interface DeadlineEntry {
  deadlineAt: number;
  timer: ReturnType<typeof setTimeout>;
}

function isActiveStatus(status: string): boolean {
  return status === 'pending' || status === 'running';
}

function hasWork(aggregate: EvalBenchAggregate): boolean {
  return aggregate.runs.some((run) => run.status === 'queued' || isActiveStatus(run.status));
}

@Injectable()
export class EvalExperimentDispatcher implements ModuleDestroyHook {
  private readonly log: Logger;
  private readonly chains = new Map<string, Promise<void>>();
  private readonly deadlines = new Map<string, DeadlineEntry>();
  private destroyed = false;

  constructor(
    private readonly repository: EvalRepositoryPort,
    private readonly coordinator: EvalRunCoordinator,
    @Inject(Logger) logger: Logger,
  ) {
    this.log = logger.child('eval-experiment-dispatcher');
    this.coordinator.setSettleListener((event) => this.onRunSettled(event));
  }

  async dispatch(orgId: string, benchId: string, principal: UserPrincipal): Promise<void> {
    if (this.destroyed) {
      return;
    }
    await this.enqueue(orgId, benchId, () => this.dispatchNow(orgId, benchId, principal));
  }

  async onModuleDestroy(): Promise<void> {
    this.destroyed = true;
    this.coordinator.setSettleListener(null);
    for (const key of [...this.deadlines.keys()]) {
      this.clearDeadline(key);
    }
    await Promise.allSettled([...this.chains.values()]);
  }

  private onRunSettled(event: EvalRunSettledEvent): void {
    if (this.destroyed) {
      return;
    }
    void this.dispatch(event.orgId, event.benchId, event.principal).catch((error) => {
      this.warn(event.orgId, event.benchId, error, 'eval dispatch after settle failed');
    });
  }

  private async enqueue(orgId: string, benchId: string, task: () => Promise<void>): Promise<void> {
    const key = deadlineKey(orgId, benchId);
    const previous = this.chains.get(key) ?? Promise.resolve();
    const current = previous.catch(() => undefined).then(task);
    const settled = current.then(
      () => undefined,
      () => undefined,
    );
    this.chains.set(key, settled);
    try {
      await current;
    } finally {
      if (this.chains.get(key) === settled) {
        this.chains.delete(key);
      }
    }
  }

  private async dispatchNow(
    orgId: string,
    benchId: string,
    principal: UserPrincipal,
  ): Promise<void> {
    const aggregate = await this.repository.getBenchAggregate(orgId, benchId);
    if (aggregate === null) {
      return;
    }
    if (!hasWork(aggregate)) {
      this.clearDeadline(deadlineKey(orgId, benchId));
      return;
    }
    await this.ensureDeadline(orgId, benchId, aggregate.bench.deadlineAt);
    if (this.deadlineExpired(orgId, benchId)) {
      await this.applyDeadline(orgId, benchId);
      return;
    }
    const activeCount = aggregate.runs.filter((run) => isActiveStatus(run.status)).length;
    const concurrency = this.concurrencyOf(aggregate);
    const capacity = Math.max(0, concurrency - activeCount);
    for (let index = 0; index < capacity; index += 1) {
      if (this.destroyed) {
        return;
      }
      if (!(await this.costGate(orgId, benchId, aggregate.bench.budget?.maxCostUsd))) {
        break;
      }
      const dispatched = await this.repository.dispatchQueuedRun(orgId, benchId, {
        now: new Date().toISOString(),
        maxConcurrency: concurrency,
      });
      if (dispatched === null) {
        break;
      }
      const current = await this.repository.getBenchAggregate(orgId, benchId);
      if (current === null) {
        break;
      }
      try {
        const request = runStartRequestOf(current, dispatched.runId, principal, {
          trialId: dispatched.trialId,
          caseId: dispatched.caseId,
          repeatIndex: dispatched.repeatIndex,
        });
        await this.coordinator.startRun(request);
      } catch (error) {
        this.warn(orgId, benchId, error, 'eval dispatch failed to start queued run');
        break;
      }
    }
    if (this.deadlineExpired(orgId, benchId)) {
      await this.applyDeadline(orgId, benchId);
    }
  }

  private concurrencyOf(aggregate: EvalBenchAggregate): number {
    const options: EvalExperimentOptions = aggregate.bench.options ?? {};
    if (options.concurrency !== undefined) {
      return Math.max(1, options.concurrency);
    }
    return EVAL_LAB_MAX_CONCURRENCY;
  }

  private async costGate(
    orgId: string,
    benchId: string,
    maxCostUsd: number | undefined,
  ): Promise<boolean> {
    if (maxCostUsd === undefined) {
      return true;
    }
    const summary = await this.repository.summarizeExperimentCost(orgId, benchId);
    if (summary.hasUnavailableCost) {
      await this.repository.markExperimentCostCapUnverified(orgId, benchId);
    }
    if (summary.knownCostUsd >= maxCostUsd) {
      await this.repository.cancelQueuedRuns(orgId, benchId, null, 'budget_exceeded');
      return false;
    }
    return true;
  }

  private async ensureDeadline(
    orgId: string,
    benchId: string,
    deadlineAtIso: string | null,
  ): Promise<void> {
    if (deadlineAtIso === null) {
      return;
    }
    const deadlineAt = Date.parse(deadlineAtIso);
    if (!Number.isFinite(deadlineAt)) {
      return;
    }
    const key = deadlineKey(orgId, benchId);
    if (this.deadlines.has(key)) {
      return;
    }
    const timer = setTimeout(
      () => {
        this.deadlines.delete(key);
        if (this.destroyed) {
          return;
        }
        void this.enqueue(orgId, benchId, () => this.applyDeadline(orgId, benchId)).catch((error) =>
          this.warn(orgId, benchId, error, 'eval deadline dispatch failed'),
        );
      },
      Math.max(0, deadlineAt - Date.now()),
    );
    (timer as { unref?: () => void }).unref?.();
    this.deadlines.set(key, { deadlineAt, timer });
  }

  private deadlineExpired(orgId: string, benchId: string): boolean {
    const entry = this.deadlines.get(deadlineKey(orgId, benchId));
    return entry !== undefined && Date.now() >= entry.deadlineAt;
  }

  private clearDeadline(key: string): void {
    const entry = this.deadlines.get(key);
    if (entry === undefined) {
      return;
    }
    clearTimeout(entry.timer);
    this.deadlines.delete(key);
  }

  private async applyDeadline(orgId: string, benchId: string): Promise<void> {
    this.clearDeadline(deadlineKey(orgId, benchId));
    await this.repository.cancelQueuedRuns(orgId, benchId, null, 'budget_exceeded');
    await this.coordinator.cancelBenchRuns(orgId, benchId, 'budget');
    const aggregate = await this.repository.getBenchAggregate(orgId, benchId);
    if (aggregate === null) {
      return;
    }
    for (const run of aggregate.runs) {
      if (!isActiveStatus(run.status)) {
        continue;
      }
      try {
        await this.coordinator.cancelStaleRun(orgId, run, 'budget');
      } catch (error) {
        this.warn(orgId, benchId, error, 'eval deadline settle failed');
      }
    }
  }

  private warn(orgId: string, benchId: string, error: unknown, message: string): void {
    this.log.warn(
      {
        orgId,
        benchId,
        error: error instanceof Error ? error.message : String(error),
      },
      message,
    );
  }
}

function deadlineKey(orgId: string, benchId: string): string {
  return `${orgId}:${benchId}`;
}
