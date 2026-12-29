// biome-ignore-all lint/style/noExcessiveLinesPerFile: coordinator owns run lifecycle serialization
import { Injectable, Logger, type ModuleDestroyHook } from '@harnesys/brix';
import type { EvalRun } from '../../domain/eval/eval-bench.ts';
import { EvalEventHubPort } from '../../domain/eval/eval-event-hub.port.ts';
import type { EvalStreamEvent } from '../../domain/eval/eval-events.ts';
import { EVAL_CANCEL_GRACE_MS } from '../../domain/eval/eval-policy.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import type { EvalCancelReason, EvalRunnerHandle } from '../../domain/eval/eval-runner.port.ts';
import { EvalRunnerPort } from '../../domain/eval/eval-runner.port.ts';
import { EvalRunStatsAccumulator } from '../../domain/eval/eval-stats.ts';
import {
  buildSettlement,
  cancelRunnerHandle,
  clearRuntimeTimers,
  consumeRunnerEvents,
  createRuntime,
  failurePlan,
  intentOutcome,
  intentPlan,
  observeRunLinkage,
  type RunRuntime,
  runKey,
  type SettlePlan,
  scheduleEvalTimeout,
  shutdownPlan,
  terminalPlan,
} from './eval-run-coordinator.helpers.ts';
import { appendTerminalEventWithRetry, settleRunWithRetry } from './eval-run-coordinator.retry.ts';
import { cancelStaleEvalRun } from './eval-run-coordinator-cancel.ts';
import {
  finishRuntimeLifecycle,
  prepareRuntimeLifecycle,
} from './eval-run-coordinator-lifecycle.ts';
import { enforceRuntimeCaseLimits } from './eval-run-coordinator-limits.ts';
import { serializeRuntime } from './eval-run-coordinator-serialize.ts';
import { appendEvalRunEvent } from './eval-run-event-append.ts';
import type { EvalRunSettledEvent } from './eval-run-settled.ts';
import { notifyEvalRunSettled } from './eval-run-settled.ts';
import type { EvalExperimentRunStartRequest } from './eval-snapshot.ts';
import { EvalTrialLifecycleService } from './eval-trial-lifecycle.service.ts';

@Injectable()
export class EvalRunCoordinator implements ModuleDestroyHook {
  private readonly runs = new Map<string, RunRuntime>();
  private readonly log: Logger;
  private settleListener: ((event: EvalRunSettledEvent) => void) | null = null;

  constructor(
    private readonly repository: EvalRepositoryPort,
    private readonly runner: EvalRunnerPort,
    private readonly hub: EvalEventHubPort,
    private readonly lifecycle: EvalTrialLifecycleService,
    logger: Logger,
  ) {
    this.log = logger.child('eval-run-coordinator');
  }

  setSettleListener(listener: ((event: EvalRunSettledEvent) => void) | null): void {
    this.settleListener = listener;
  }

  async startRun(request: EvalExperimentRunStartRequest): Promise<void> {
    const key = runKey(request.orgId, request.runId);
    if (this.runs.has(key)) {
      return;
    }
    const runtime = createRuntime(request);
    this.runs.set(key, runtime);
    const claimAt = new Date().toISOString();
    let claimed: EvalRun | null = null;
    try {
      claimed = await this.repository.claimRun(request.orgId, request.runId, claimAt);
    } catch (error) {
      this.warn(runtime, error, 'eval run claim failed');
      const plan =
        runtime.intent !== null
          ? intentPlan(runtime.intent.reason)
          : failurePlan('runner_spawn_failed', 'Eval runner failed to start');
      await settleRunWithRetry(
        runtime,
        buildSettlement(runtime, plan, new Date().toISOString()),
        (orgId, runId, settlement) => this.repository.settleRun(orgId, runId, settlement),
        this.warn,
      );
      this.releaseRuntime(runtime);
      notifyEvalRunSettled(this.settleListener, runtime, plan.status, this.warn);
      return;
    }
    if (runtime.settled) {
      return;
    }
    if (claimed === null) {
      this.releaseRuntime(runtime);
      return;
    }
    runtime.startedAt = claimed.startedAt ?? claimAt;
    runtime.accumulator = new EvalRunStatsAccumulator(runtime.startedAt);
    if (!(await prepareRuntimeLifecycle(this.lifecycle, runtime, this.warn))) {
      return;
    }
    scheduleEvalTimeout(runtime, (target, reason) => this.recordIntent(target, reason));
    try {
      await serializeRuntime(runtime, () =>
        appendEvalRunEvent(this.repository, this.hub, runtime, { type: 'run.started' }, this.warn),
      );
    } catch (error) {
      this.warn(runtime, error, 'eval run start event append failed');
    }
    if (runtime.settled) {
      return;
    }
    if (runtime.intent !== null) {
      void this.settleIntent(runtime);
      return;
    }
    void this.launchRunner(runtime);
  }

  async cancelRun(
    orgId: string,
    runId: string,
    reason: EvalCancelReason = 'user_cancel',
  ): Promise<void> {
    const runtime = this.runs.get(runKey(orgId, runId));
    if (runtime === undefined) {
      return;
    }
    this.recordIntent(runtime, reason);
    await runtime.done;
  }

  async cancelBenchRuns(
    orgId: string,
    benchId: string,
    reason: EvalCancelReason = 'user_cancel',
  ): Promise<void> {
    const targets = [...this.runs.values()].filter(
      (runtime) => runtime.request.orgId === orgId && runtime.request.benchId === benchId,
    );
    await Promise.all(
      targets.map(async (runtime) => {
        this.recordIntent(runtime, reason);
        await runtime.done;
      }),
    );
  }

  async cancelStaleRun(
    orgId: string,
    run: EvalRun,
    reason: EvalCancelReason = 'user_cancel',
  ): Promise<void> {
    const { repository, hub, log } = this;
    await cancelStaleEvalRun({ repository, hub, log, orgId, run, reason });
  }

  async onModuleDestroy(): Promise<void> {
    const runtimes = [...this.runs.values()];
    await Promise.all(runtimes.map((runtime) => this.shutdownRuntime(runtime)));
  }

  private async launchRunner(runtime: RunRuntime): Promise<void> {
    let handle: EvalRunnerHandle;
    try {
      handle = await this.runner.start(runtime.request);
    } catch {
      if (runtime.settled) {
        return;
      }
      if (runtime.intent !== null) {
        await this.settleIntent(runtime);
        return;
      }
      this.warn(runtime, 'runner start rejected', 'eval runner start failed');
      await this.settleFailure(runtime, 'runner_spawn_failed', 'Eval runner failed to start');
      return;
    }
    if (runtime.settled) {
      await cancelRunnerHandle(runtime, handle, 'shutdown', this.warn);
      return;
    }
    runtime.handle = handle;
    void observeRunLinkage(
      runtime,
      handle,
      (orgId, runId, link) => this.repository.linkRun(orgId, runId, link),
      this.warn,
    );
    if (runtime.intent !== null) {
      this.beginHandleCancel(runtime);
    }
    void this.consume(runtime, handle);
  }

  private consume(runtime: RunRuntime, handle: EvalRunnerHandle): Promise<void> {
    return consumeRunnerEvents(runtime, handle, {
      appendEvent: (target, event) =>
        serializeRuntime(target, () =>
          appendEvalRunEvent(this.repository, this.hub, target, event, this.warn),
        ),
      enforceLimits: async (target) => {
        enforceRuntimeCaseLimits(
          target,
          (runtime, reason) => this.recordIntent(runtime, reason),
          this.warn,
        );
      },
      settleFromTerminal: (target, event) => this.settleFromTerminal(target, event),
      settleIntent: (target) => this.settleIntent(target),
      settleFailure: (target, code, message) => this.settleFailure(target, code, message),
      handleStreamError: (target) => this.handleStreamError(target),
    });
  }

  private async handleStreamError(runtime: RunRuntime): Promise<void> {
    if (runtime.settled) {
      return;
    }
    this.warn(runtime, 'event stream failed', 'eval run event stream failed');
    if (runtime.intent !== null) {
      await this.settleIntent(runtime);
      return;
    }
    await this.settleFailure(runtime, 'runner_failed', 'Runner stream failed');
  }

  private settleFromTerminal(runtime: RunRuntime, event: EvalStreamEvent): Promise<void> {
    if (runtime.intent !== null) {
      if (runtime.intent.reason === 'shutdown') {
        return this.settlePlan(runtime, intentPlan('shutdown'));
      }
      const outcome = intentOutcome(runtime.intent.reason);
      return this.settlePlan(runtime, { event, ...outcome });
    }
    const plan = terminalPlan(event);
    return plan === null ? runtime.done : this.settlePlan(runtime, plan);
  }

  private settleIntent(runtime: RunRuntime): Promise<void> {
    const intent = runtime.intent;
    if (intent === null) {
      return runtime.done;
    }
    return this.settlePlan(runtime, intentPlan(intent.reason));
  }

  private settleFailure(runtime: RunRuntime, code: string, message: string): Promise<void> {
    return this.settlePlan(runtime, failurePlan(code, message));
  }

  private settlePlan(runtime: RunRuntime, plan: SettlePlan): Promise<void> {
    if (runtime.settled) {
      return runtime.done;
    }
    runtime.settled = true;
    clearRuntimeTimers(runtime);
    const status = plan.status;
    return serializeRuntime(runtime, async () => {
      let finalText: string | null = null;
      try {
        if (runtime.accumulator !== null) {
          await appendTerminalEventWithRetry(
            runtime,
            plan.event,
            (target, event) =>
              appendEvalRunEvent(this.repository, this.hub, target, event, this.warn),
            this.warn,
          );
        }
        const endedAt = new Date().toISOString();
        const settlement = buildSettlement(runtime, plan, endedAt);
        finalText = settlement.finalText;
        await settleRunWithRetry(
          runtime,
          settlement,
          (orgId, runId, value) => this.repository.settleRun(orgId, runId, value),
          this.warn,
        );
      } finally {
        await finishRuntimeLifecycle({
          lifecycle: this.lifecycle,
          runtime,
          status,
          finalText,
          error: plan.error,
          warn: this.warn,
        });
        this.runs.delete(runKey(runtime.request.orgId, runtime.request.runId));
        runtime.handle = null;
        runtime.resolveDone();
        notifyEvalRunSettled(this.settleListener, runtime, status, this.warn);
      }
    });
  }

  private async shutdownRuntime(runtime: RunRuntime): Promise<void> {
    if (runtime.intent === null) {
      runtime.intent = { reason: 'shutdown' };
      if (runtime.timeoutTimer !== null) {
        clearTimeout(runtime.timeoutTimer);
        runtime.timeoutTimer = null;
      }
    }
    const reason = runtime.intent.reason;
    const plan = reason === 'shutdown' ? shutdownPlan() : intentPlan(reason);
    const handle = runtime.handle;
    if (handle !== null) {
      await cancelRunnerHandle(runtime, handle, reason, this.warn);
    }
    await this.settlePlan(runtime, plan);
  }

  private recordIntent(runtime: RunRuntime, reason: EvalCancelReason): void {
    if (runtime.settled || runtime.intent !== null) {
      return;
    }
    runtime.intent = { reason };
    if (runtime.timeoutTimer !== null) {
      clearTimeout(runtime.timeoutTimer);
      runtime.timeoutTimer = null;
    }
    if (runtime.handle !== null) {
      this.beginHandleCancel(runtime);
    }
  }

  private beginHandleCancel(runtime: RunRuntime): void {
    const handle = runtime.handle;
    const intent = runtime.intent;
    if (handle === null || intent === null || runtime.graceTimer !== null) {
      return;
    }
    runtime.graceTimer = setTimeout(() => {
      runtime.graceTimer = null;
      void this.settleIntent(runtime);
    }, EVAL_CANCEL_GRACE_MS);
    void cancelRunnerHandle(runtime, handle, intent.reason, this.warn);
  }

  private releaseRuntime(runtime: RunRuntime): void {
    clearRuntimeTimers(runtime);
    this.runs.delete(runKey(runtime.request.orgId, runtime.request.runId));
    runtime.handle = null;
    runtime.resolveDone();
  }

  private readonly warn = (runtime: RunRuntime, error: unknown, message: string): void => {
    this.log.warn(
      {
        orgId: runtime.request.orgId,
        benchId: runtime.request.benchId,
        runId: runtime.request.runId,
        error: error instanceof Error ? error.message : String(error),
      },
      message,
    );
  };
}
