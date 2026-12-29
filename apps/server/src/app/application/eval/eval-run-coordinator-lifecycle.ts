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
  await finishRuntimeLifecycle({
    lifecycle,
    runtime,
    status: 'failed',
    finalText: null,
    error: null,
    warn,
  });
  return false;
}

export async function finishRuntimeLifecycle(input: {
  lifecycle: EvalTrialLifecycleService;
  runtime: RunRuntime;
  status: EvalTerminalRunStatus;
  finalText: string | null;
  error: EvalRunError | null;
  warn: CoordinatorWarn;
}): Promise<void> {
  try {
    await input.lifecycle.finishRun({
      orgId: input.runtime.request.orgId,
      runId: input.runtime.request.runId,
      status: input.status,
      finalText: input.finalText,
      error: input.error,
    });
  } catch (error) {
    input.warn(input.runtime, error, 'eval trial lifecycle finalization failed');
  }
}
