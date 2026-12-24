import type { EvalRunError, EvalTerminalRunStatus } from '../../domain/eval/eval-events.ts';
import type { CoordinatorWarn, RunRuntime } from './eval-run-coordinator.helpers.ts';
import type { EvalTrialLifecycleService } from './eval-trial-lifecycle.service.ts';

export async function prepareRuntimeLifecycle(
  lifecycle: EvalTrialLifecycleService,
  runtime: RunRuntime,
  warn: CoordinatorWarn,
): Promise<boolean> {
  try {
    runtime.request = await lifecycle.prepareRun(runtime.request);
  } catch (error) {
    warn(runtime, error, 'eval trial lifecycle prepare failed');
  }
  if (!runtime.settled) {
    return true;
  }
  await finishRuntimeLifecycle(lifecycle, runtime, 'failed', null, null, warn);
  return false;
}

export async function finishRuntimeLifecycle(
  lifecycle: EvalTrialLifecycleService,
  runtime: RunRuntime,
  status: EvalTerminalRunStatus,
  finalText: string | null,
  error: EvalRunError | null,
  warn: CoordinatorWarn,
): Promise<void> {
  try {
    await lifecycle.finishRun({
      orgId: runtime.request.orgId,
      runId: runtime.request.runId,
      status,
      finalText,
      error,
    });
  } catch (error) {
    warn(runtime, error, 'eval trial lifecycle finalization failed');
  }
}
