import { useThreadStore } from '@/entities/thread';
import { getActiveQueryClient } from '@/shared/lib/query-client';
import { cachedUnreadThreadIds, scheduleMarkThreadRead } from './mark-thread-read';

export function scheduleMarkAllThreadsRead(orgId: string): void {
  const ids = new Set<string>();
  const unread = useThreadStore
    .getState()
    .items.filter((item) => item.orgId === orgId && item.unread);
  for (const thread of unread) {
    ids.add(thread.id);
  }
  for (const id of cachedUnreadThreadIds(getActiveQueryClient(), orgId)) {
    ids.add(id);
  }
  for (const id of ids) {
    scheduleMarkThreadRead(id);
  }
}
