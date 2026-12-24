import { isTerminalEvalStreamEvent } from '@harnesys/contracts';
import type { EvalRun } from '../../domain/eval/eval-bench.ts';
import type {
  EvalRunError,
  EvalRunSettlement,
  EvalStreamEvent,
  EvalTerminalRunStatus,
} from '../../domain/eval/eval-events.ts';
import type {
  EvalCancelReason,
  EvalRunLink,
  EvalRunnerHandle,
} from '../../domain/eval/eval-runner.port.ts';
import { EvalRunStatsAccumulator, emptyEvalRunStats } from '../../domain/eval/eval-stats.ts';
import { resolveEvalCaseTimeoutMs } from '../../domain/eval/eval-suite.ts';
import type { EvalExperimentRunStartRequest } from './eval-snapshot.ts';

export interface RunIntent {
  reason: EvalCancelReason;
}

export interface RunRuntime {
  request: EvalExperimentRunStartRequest;
  startedAt: string | null;
  accumulator: EvalRunStatsAccumulator | null;
  handle: EvalRunnerHandle | null;
  link: EvalRunLink | null;
  intent: RunIntent | null;
  settled: boolean;
  timeoutTimer: ReturnType<typeof setTimeout> | null;
  graceTimer: ReturnType<typeof setTimeout> | null;
  chain: Promise<void>;
  done: Promise<void>;
  resolveDone: () => void;
}

export interface SettlePlan {
  event: EvalStreamEvent;
  status: EvalTerminalRunStatus;
  error: EvalRunError | null;
}

export interface RunnerEventSink {
  appendEvent(runtime: RunRuntime, event: EvalStreamEvent): Promise<void>;
  enforceLimits(runtime: RunRuntime): Promise<void>;
  settleFromTerminal(runtime: RunRuntime, event: EvalStreamEvent): Promise<void>;
  settleIntent(runtime: RunRuntime): Promise<void>;
  settleFailure(runtime: RunRuntime, code: string, message: string): Promise<void>;
  handleStreamError(runtime: RunRuntime, error: unknown): Promise<void>;
}

export function runKey(orgId: string, runId: string): string {
  return `${orgId}:${runId}`;
}

export function clearRuntimeTimers(runtime: RunRuntime): void {
  if (runtime.timeoutTimer !== null) {
    clearTimeout(runtime.timeoutTimer);
    runtime.timeoutTimer = null;
  }
  if (runtime.graceTimer !== null) {
    clearTimeout(runtime.graceTimer);
    runtime.graceTimer = null;
  }
}

export function createRuntime(request: EvalExperimentRunStartRequest): RunRuntime {
  let resolveDone = (): void => undefined;
  const done = new Promise<void>((resolve) => {
    resolveDone = resolve;
  });
  return {
    request,
    startedAt: null,
    accumulator: null,
    handle: null,
    link: null,
    intent: null,
    settled: false,
    timeoutTimer: null,
    graceTimer: null,
    chain: Promise.resolve(),
    done,
    resolveDone,
  };
}

function matchesIntent(reason: EvalCancelReason, event: EvalStreamEvent): boolean {
  if (reason === 'user_cancel' || reason === 'budget') {
    return event.type === 'run.cancelled';
  }
  if (reason === 'timeout') {
    return event.type === 'run.timedOut';
  }
  return isTerminalEvalStreamEvent(event);
}

export function intentOutcome(reason: EvalCancelReason): {
  status: EvalTerminalRunStatus;
  error: EvalRunError;
} {
  if (reason === 'timeout') {
    return { status: 'timed_out', error: { code: 'timed_out', message: 'Run timed out' } };
  }
  if (reason === 'shutdown') {
    return {
      status: 'failed',
      error: { code: 'server_shutdown', message: 'Server is shutting down' },
    };
  }
  if (reason === 'budget') {
    return {
      status: 'cancelled',
      error: { code: 'budget_exceeded', message: 'Experiment budget exceeded' },
    };
  }
  return {
    status: 'cancelled',
    error: { code: 'cancelled_by_user', message: 'Run cancelled by user' },
  };
}

export function intentPlan(reason: EvalCancelReason): SettlePlan {
  const outcome = intentOutcome(reason);
  if (reason === 'timeout') {
    return { ...outcome, event: { type: 'run.timedOut', reason: 'timeout' } };
  }
  if (reason === 'shutdown') {
    return {
      ...outcome,
      event: {
        type: 'run.failed',
        code: 'server_shutdown',
        message: 'Server is shutting down',
      },
    };
  }
  if (reason === 'budget') {
    return { ...outcome, event: { type: 'run.cancelled', reason: 'budget_exceeded' } };
  }
  return { ...outcome, event: { type: 'run.cancelled', reason: 'user_cancel' } };
}

export function terminalPlan(event: EvalStreamEvent): SettlePlan | null {
  switch (event.type) {
    case 'run.completed':
      return { event, status: 'completed', error: null };
    case 'run.failed':
      return {
        event,
        status: 'failed',
        error: { code: event.code, message: event.message },
      };
    case 'run.cancelled':
      return { event, status: 'cancelled', error: cancelledErrorOf(event.reason) };
    case 'run.timedOut':
      return {
        event,
        status: 'timed_out',
        error: {
          code: 'timed_out',
          message: event.reason.length > 0 ? event.reason : 'Run timed out',
        },
      };
    default:
      return null;
  }
}

function cancelledErrorOf(reason: string): EvalRunError {
  if (reason === 'budget_exceeded') {
    return { code: 'budget_exceeded', message: 'Experiment budget exceeded' };
  }
  return { code: 'cancelled_by_user', message: reason.length > 0 ? reason : 'Run cancelled' };
}

export function failurePlan(code: string, message: string): SettlePlan {
  return {
    event: { type: 'run.failed', code, message },
    status: 'failed',
    error: { code, message },
  };
}

export function shutdownPlan(): SettlePlan {
  return failurePlan('server_shutdown', 'Server is shutting down');
}

export function buildSettlement(
  runtime: RunRuntime,
  plan: SettlePlan,
  endedAt: string,
): EvalRunSettlement {
  const accumulator = runtime.accumulator;
  const stats =
    accumulator === null ? emptyEvalRunStats() : accumulator.snapshot(Date.parse(endedAt));
  return {
    status: plan.status,
    endedAt,
    wallTimeMs: stats.wallTimeMs ?? 0,
    stats,
    finalText: accumulator?.resolveFinalText(plan.event) ?? null,
    error: plan.error,
    threadId: runtime.link?.threadId ?? null,
    threadRunId: runtime.link?.threadRunId ?? null,
  };
}

export function buildRunIntentSettlement(
  run: EvalRun,
  reason: EvalCancelReason,
  endedAt: string,
): EvalRunSettlement {
  const outcome = intentOutcome(reason);
  const startedMs = run.startedAt === null ? Number.NaN : Date.parse(run.startedAt);
  const endedMs = Date.parse(endedAt);
  const wallTimeMs =
    Number.isFinite(startedMs) && Number.isFinite(endedMs) ? Math.max(0, endedMs - startedMs) : 0;
  const stats = { ...run.stats, wallTimeMs };
  return {
    status: outcome.status,
    endedAt,
    wallTimeMs,
    stats,
    finalText: run.finalText,
    error: outcome.error,
    threadId: run.threadId,
    threadRunId: run.threadRunId,
  };
}

export function buildCancelledSettlement(run: EvalRun, endedAt: string): EvalRunSettlement {
  return buildRunIntentSettlement(run, 'user_cancel', endedAt);
}

export function buildBudgetCancelledSettlement(run: EvalRun, endedAt: string): EvalRunSettlement {
  return buildRunIntentSettlement(run, 'budget', endedAt);
}

export type CoordinatorWarn = (runtime: RunRuntime, error: unknown, message: string) => void;

export async function observeRunLinkage(
  runtime: RunRuntime,
  handle: EvalRunnerHandle,
  linkRun: (orgId: string, runId: string, link: EvalRunLink) => Promise<void>,
  warn: CoordinatorWarn,
): Promise<void> {
  try {
    for await (const link of handle.linkage) {
      runtime.link = link;
      if (link === null) {
        continue;
      }
      try {
        await linkRun(runtime.request.orgId, runtime.request.runId, link);
      } catch (error) {
        warn(runtime, error, 'eval run link persistence failed');
      }
    }
  } catch (error) {
    warn(runtime, error, 'eval run linkage failed');
  }
}

export async function cancelRunnerHandle(
  runtime: RunRuntime,
  handle: EvalRunnerHandle,
  reason: EvalCancelReason,
  warn: CoordinatorWarn,
): Promise<void> {
  try {
    await handle.cancel(reason);
  } catch {
    warn(runtime, 'cancel failed', 'eval run cancel failed');
  }
}

export function scheduleEvalTimeout(
  runtime: RunRuntime,
  onTimeout: (runtime: RunRuntime, reason: EvalCancelReason) => void,
): void {
  const startedMs = runtime.startedAt === null ? Date.now() : Date.parse(runtime.startedAt);
  const timeoutMs = resolveEvalCaseTimeoutMs(
    runtime.request.limits,
    runtime.request.timeoutMs ?? null,
  );
  const delay = Math.max(0, startedMs + timeoutMs - Date.now());
  runtime.timeoutTimer = setTimeout(() => {
    runtime.timeoutTimer = null;
    onTimeout(runtime, 'timeout');
  }, delay);
}

async function handleRunnerEvent(
  runtime: RunRuntime,
  event: EvalStreamEvent,
  sink: RunnerEventSink,
): Promise<boolean> {
  if (!isTerminalEvalStreamEvent(event)) {
    await sink.appendEvent(runtime, event);
    await sink.enforceLimits(runtime);
    return true;
  }
  if (runtime.intent === null) {
    await sink.settleFromTerminal(runtime, event);
    return false;
  }
  if (matchesIntent(runtime.intent.reason, event)) {
    await sink.settleFromTerminal(runtime, event);
    return !runtime.settled;
  }
  return true;
}

async function finishRunnerEvents(runtime: RunRuntime, sink: RunnerEventSink): Promise<void> {
  if (runtime.settled) {
    return;
  }
  if (runtime.intent !== null) {
    await sink.settleIntent(runtime);
    return;
  }
  await sink.settleFailure(runtime, 'runner_no_terminal', 'Runner ended without a terminal event');
}

export async function consumeRunnerEvents(
  runtime: RunRuntime,
  handle: EvalRunnerHandle,
  sink: RunnerEventSink,
): Promise<void> {
  try {
    for await (const event of handle.events) {
      if (runtime.settled) {
        return;
      }
      if (!(await handleRunnerEvent(runtime, event, sink))) {
        return;
      }
    }
    await finishRunnerEvents(runtime, sink);
  } catch (error) {
    if (!runtime.settled) {
      await sink.handleStreamError(runtime, error);
    }
  }
}
