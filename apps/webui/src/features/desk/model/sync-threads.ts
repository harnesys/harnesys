import { toClientThread, useThreadStore } from '@/entities/thread';
import { syncRunStateFromThread } from '@/features/send-message/model/sync-run-state';
import { listThreads } from '@/shared/api';
import { isHiddenWorkflowThread } from './waiting-state';

export async function syncThreadsFromServer(orgId: string): Promise<void> {
  try {
    const summaries = await listThreads(orgId);
    const store = useThreadStore.getState();
    for (const summary of summaries) {
      if (isHiddenWorkflowThread(summary)) {
        continue;
      }
      const next = toClientThread(summary);
      syncRunStateFromThread(next.id, next.activeRun ?? null);
      const current = store.byId(next.id);
      if (current && isEqualThreadState(current, next)) {
        continue;
      }
      store.upsert(next);
    }
  } catch {
    // best-effort refresh; desk hydrate covers the rest
  }
}

function isEqualThreadState(
  a: { updatedAt: string; activeRunId?: string | null; unread: boolean },
  b: { updatedAt: string; activeRunId?: string | null; unread: boolean },
): boolean {
  return a.updatedAt === b.updatedAt && a.activeRunId === b.activeRunId && a.unread === b.unread;
}
