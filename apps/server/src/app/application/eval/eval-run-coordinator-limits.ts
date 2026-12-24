import { exceededEvalCaseLimit } from '../../domain/eval/eval-case-limits.ts';
import type { EvalCancelReason } from '../../domain/eval/eval-runner.port.ts';
import type { CoordinatorWarn, RunRuntime } from './eval-run-coordinator.helpers.ts';

export function enforceRuntimeCaseLimits(
  runtime: RunRuntime,
  recordIntent: (runtime: RunRuntime, reason: EvalCancelReason) => void,
  warn: CoordinatorWarn,
): void {
  if (runtime.settled || runtime.intent !== null || runtime.accumulator === null) {
    return;
  }
  const limits = runtime.request.limits;
  if (limits === undefined) {
    return;
  }
  const violation = exceededEvalCaseLimit(runtime.accumulator.snapshot(Date.now()), limits);
  if (violation === null) {
    return;
  }
  warn(
    runtime,
    new Error(`case ${violation.limit} exceeded (${violation.actual} > ${violation.allowed})`),
    'eval case limit exceeded',
  );
  recordIntent(runtime, 'budget');
}
