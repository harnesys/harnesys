import type { Thread } from '@/entities/thread';

export function matchesThreadTitle(thread: Thread, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) {
    return true;
  }
  return thread.title.toLowerCase().includes(needle);
}
