import { RUN_NON_TERMINAL, type RunRecord } from 'harnesys';
import type { ThreadQueueDrainResult } from '../../domain/thread/local-executor.port.ts';
import type { ThreadQueueDrainerDeps } from './org-runtime-queue.ts';

export async function busyResultOf(
  deps: ThreadQueueDrainerDeps,
  active: RunRecord,
): Promise<ThreadQueueDrainResult> {
  if (active.status === 'waiting' && deps.preemptTimerWait !== undefined) {
    await deps.preemptTimerWait(active).catch(() => false);
  }
  return active.status === 'needs_input'
    ? { status: 'busy', reason: 'pending_ask' }
    : { status: 'busy' };
}

export async function steeringTargetIsLive(
  deps: ThreadQueueDrainerDeps,
  runId: string,
): Promise<boolean> {
  const target = await deps.lifecycle.get(runId);
  if (target === null) {
    return false;
  }
  return RUN_NON_TERMINAL.includes(target.status);
}
