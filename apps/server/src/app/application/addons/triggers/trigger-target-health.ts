import type { TriggerInstanceRow } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import type { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import { triggerInstanceThreadId } from '../../threads/trigger-thread-binding.ts';

export interface TriggerTargetHealth {
  threadId: string | null;
  missing: boolean;
  archived: boolean;
}

export async function triggerTargetHealth(
  threads: ThreadRepositoryPort,
  orgId: string,
  instance: TriggerInstanceRow,
): Promise<TriggerTargetHealth> {
  const threadId = triggerInstanceThreadId(instance) ?? null;
  if (threadId === null) {
    return { threadId: null, missing: false, archived: false };
  }
  const thread = await threads.findById(orgId, threadId);
  if (thread === undefined) {
    return { threadId, missing: true, archived: false };
  }
  const archived = (thread.archivedAt ?? null) !== null;
  return { threadId, missing: archived, archived };
}

export function missingTargetWarning(enabled: boolean, threadId: string, archived = false): string {
  if (archived) {
    return enabled
      ? `Wake thread ${threadId} is archived: this automation looks active but fires nothing. Restore the thread, retarget it to an active thread, or delete it.`
      : `Paused; its wake thread ${threadId} is archived. Restore the thread or retarget it to an active thread and enable it again.`;
  }
  return enabled
    ? `Wake thread ${threadId} no longer exists: this automation looks active but fires nothing. Retarget it to an existing thread or delete it.`
    : `Paused; its wake thread ${threadId} no longer exists. Retarget it to an existing thread and enable it again.`;
}
