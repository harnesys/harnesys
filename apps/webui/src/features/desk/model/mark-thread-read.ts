import type { QueryClient } from '@tanstack/react-query';
import { toClientThread, useThreadStore } from '@/entities/thread';
import { markThreadRead as markThreadReadRequest } from '@/shared/api';
import { getActiveQueryClient } from '@/shared/lib/query-client';

const pending = new Map<string, ReturnType<typeof setTimeout>>();
const inFlight = new Set<string>();

interface CachedThreadLike {
  id: string;
  unread?: boolean;
}

function isCachedThreadLike(item: unknown): item is CachedThreadLike {
  return (
    item !== null && typeof item === 'object' && typeof (item as CachedThreadLike).id === 'string'
  );
}

function isCachedThreadList(data: unknown): data is CachedThreadLike[] {
  return Array.isArray(data) && data.every(isCachedThreadLike);
}

export function patchCachedThreadRead(queryClient: QueryClient | null, threadId: string): void {
  if (!queryClient) {
    return;
  }
  queryClient.setQueriesData<unknown>({ queryKey: ['desk', 'threads'] }, (data: unknown) => {
    if (!isCachedThreadList(data)) {
      return data;
    }
    let changed = false;
    const next = data.map((item) => {
      if (item.id !== threadId || item.unread !== true) {
        return item;
      }
      changed = true;
      return { ...item, unread: false };
    });
    return changed ? next : data;
  });
}

export function cachedThreadUnread(queryClient: QueryClient | null, orgId: string): boolean {
  if (!queryClient) {
    return false;
  }
  const entries = queryClient.getQueriesData<unknown>({ queryKey: ['desk', 'threads', orgId] });
  for (const [, data] of entries) {
    if (!isCachedThreadList(data)) {
      continue;
    }
    if (data.some((item) => item.unread === true)) {
      return true;
    }
  }
  return false;
}

export function cachedUnreadThreadIds(queryClient: QueryClient | null, orgId: string): string[] {
  if (!queryClient) {
    return [];
  }
  const ids = new Set<string>();
  const entries = queryClient.getQueriesData<unknown>({ queryKey: ['desk', 'threads', orgId] });
  for (const [, data] of entries) {
    if (!isCachedThreadList(data)) {
      continue;
    }
    for (const item of data) {
      if (item.unread === true) {
        ids.add(item.id);
      }
    }
  }
  return [...ids];
}

export function scheduleMarkThreadRead(threadId: string): void {
  const store = useThreadStore.getState();
  const known = store.byId(threadId);
  patchCachedThreadRead(getActiveQueryClient(), threadId);
  if (known) {
    if (!known.unread) {
      return;
    }
    store.markRead(threadId);
  }
  const existing = pending.get(threadId);
  if (existing) {
    clearTimeout(existing);
  }
  pending.set(
    threadId,
    setTimeout(() => {
      pending.delete(threadId);
      void flushMarkThreadRead(threadId);
    }, 250),
  );
}

async function flushMarkThreadRead(threadId: string): Promise<void> {
  if (inFlight.has(threadId)) {
    return;
  }
  inFlight.add(threadId);
  try {
    const record = await markThreadReadRequest(threadId);
    if (useThreadStore.getState().byId(threadId)) {
      useThreadStore.getState().upsert(toClientThread(record));
    }
    patchCachedThreadRead(getActiveQueryClient(), threadId);
  } catch {
  } finally {
    inFlight.delete(threadId);
  }
}
