import { useThreadStore } from '@/entities/thread';
import { scheduleMarkThreadRead } from './mark-thread-read';

export function scheduleMarkAllThreadsRead(orgId: string): void {
  const unread = useThreadStore
    .getState()
    .items.filter((item) => item.orgId === orgId && item.unread);
  for (const thread of unread) {
    scheduleMarkThreadRead(thread.id);
  }
}
