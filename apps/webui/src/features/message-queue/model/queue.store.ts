import type { MessageQuote } from '@harnesys/contracts';
import { create } from 'zustand';
import { listThreadQueue, queueThreadMessage, type ThreadQueueItem } from '@/shared/api';

interface ThreadQueueState {
  items: Record<string, ThreadQueueItem[]>;
  loaded: Record<string, boolean>;
  apply: (threadId: string, items: ThreadQueueItem[]) => void;
  refresh: (threadId: string) => Promise<void>;
  add: (
    threadId: string,
    body: { text: string; clientEventId?: string; quote?: MessageQuote },
  ) => Promise<ThreadQueueItem[]>;
  discardDelivered: (threadId: string, clientEventId: string) => void;
  clear: (threadId: string) => void;
}

export const useThreadQueueStore = create<ThreadQueueState>((set) => ({
  items: {},
  loaded: {},
  apply(threadId, items) {
    set((state) => ({
      items: { ...state.items, [threadId]: items },
      loaded: { ...state.loaded, [threadId]: true },
    }));
  },
  async refresh(threadId) {
    try {
      const items = await listThreadQueue(threadId);
      set((state) => ({
        items: { ...state.items, [threadId]: items },
        loaded: { ...state.loaded, [threadId]: true },
      }));
    } catch {}
  },
  async add(threadId, body) {
    const items = await queueThreadMessage(threadId, body);
    set((state) => ({
      items: { ...state.items, [threadId]: items },
      loaded: { ...state.loaded, [threadId]: true },
    }));
    return items;
  },
  discardDelivered(threadId, clientEventId) {
    set((state) => {
      const items = state.items[threadId];
      if (items === undefined || !items.some((item) => item.clientEventId === clientEventId)) {
        return state;
      }
      return {
        items: {
          ...state.items,
          [threadId]: items.filter((item) => item.clientEventId !== clientEventId),
        },
      };
    });
  },
  clear(threadId) {
    set((state) => {
      const { [threadId]: _gone, ...rest } = state.items;
      const { [threadId]: _loaded, ...loaded } = state.loaded;
      return { items: rest, loaded };
    });
  },
}));
