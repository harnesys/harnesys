import type { EvalRunSettlement, EvalStreamEvent } from '../../domain/eval/eval-events.ts';
import {
  EVAL_SETTLE_RETRY_ATTEMPTS,
  EVAL_SETTLE_RETRY_DELAY_MS,
} from '../../domain/eval/eval-policy.ts';
import type { CoordinatorWarn, RunRuntime } from './eval-run-coordinator.helpers.ts';

function delay(ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

export async function appendTerminalEventWithRetry(
  runtime: RunRuntime,
  event: EvalStreamEvent,
  appendEvent: (runtime: RunRuntime, event: EvalStreamEvent) => Promise<void>,
  warn: CoordinatorWarn,
): Promise<void> {
  for (let attempt = 0; attempt <= EVAL_SETTLE_RETRY_ATTEMPTS; attempt += 1) {
    try {
      await appendEvent(runtime, event);
      return;
    } catch (error) {
      if (attempt >= EVAL_SETTLE_RETRY_ATTEMPTS) {
        warn(runtime, error, 'eval terminal event append failed after retries');
        return;
      }
      warn(runtime, error, 'eval terminal event append failed; retrying');
      await delay(EVAL_SETTLE_RETRY_DELAY_MS);
    }
  }
}

export async function settleRunWithRetry(
  runtime: RunRuntime,
  settlement: EvalRunSettlement,
  settleRun: (orgId: string, runId: string, settlement: EvalRunSettlement) => Promise<unknown>,
  warn: CoordinatorWarn,
): Promise<void> {
  for (let attempt = 0; attempt <= EVAL_SETTLE_RETRY_ATTEMPTS; attempt += 1) {
    try {
      await settleRun(runtime.request.orgId, runtime.request.runId, settlement);
      return;
    } catch (error) {
      if (attempt >= EVAL_SETTLE_RETRY_ATTEMPTS) {
        warn(runtime, error, 'eval run settle failed after retries');
        return;
      }
      warn(runtime, error, 'eval run settle failed; retrying');
      await delay(EVAL_SETTLE_RETRY_DELAY_MS);
    }
  }
}
