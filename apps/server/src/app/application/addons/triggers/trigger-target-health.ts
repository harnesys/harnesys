import type { TriggerInstanceRow } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import type { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import { triggerInstanceThreadId } from '../../threads/trigger-thread-binding.ts';

export interface TriggerTargetHealth {
  threadId: string | null;
  missing: boolean;
}

export async function triggerTargetHealth(
  threads: ThreadRepositoryPort,
  orgId: string,
  instance: TriggerInstanceRow,
): Promise<TriggerTargetHealth> {
  const threadId = triggerInstanceThreadId(instance) ?? null;
  if (threadId === null) {
    return { threadId: null, missing: false };
  }
  return { threadId, missing: (await threads.findById(orgId, threadId)) === undefined };
}

export function missingTargetWarning(enabled: boolean, threadId: string): string {
  return enabled
    ? `Wake thread ${threadId} no longer exists: this automation looks active but fires nothing. Retarget it to an existing thread or delete it.`
    : `Paused; its wake thread ${threadId} no longer exists. Retarget it to an existing thread and enable it again.`;
}
