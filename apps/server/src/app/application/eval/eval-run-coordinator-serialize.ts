import type { RunRuntime } from './eval-run-coordinator.helpers.ts';

export function serializeRuntime(runtime: RunRuntime, task: () => Promise<void>): Promise<void> {
  const next = runtime.chain.then(task, task);
  runtime.chain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}
