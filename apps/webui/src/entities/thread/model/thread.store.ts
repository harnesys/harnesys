import type { WorkspaceRef } from '@harnesys/contracts';
import { type ThreadLastError, threadsForAgent } from '@harnesys/studio-shared';
import { create } from 'zustand';
import { usePausableStore } from '@/shared/lib/tab-pause';
import { latestThread, type Thread, viewerMutedIn } from './thread';

interface ThreadStore {
  items: Thread[];
  viewerActorId: string | null;
  viewingAtEnd: Record<string, boolean>;
  byId: (id: string) => Thread | undefined;
  forAgent: (agentId: string) => Thread[];
  latestForAgent: (agentId: string) => Thread | undefined;
  hasUnreadForAgent: (agentId: string) => boolean;
  setViewerActorId: (actorId: string | null) => void;
  isMuted: (threadId: string) => boolean;
  upsert: (thread: Thread) => void;
  replaceOrg: (orgId: string, threads: Thread[]) => void;
  markRead: (threadId: string) => void;
  markUnread: (threadId: string) => void;
  setLastError: (threadId: string, lastError: ThreadLastError | null) => void;
  setPinned: (threadId: string, pinned: boolean) => void;
  setWorkspaceRef: (threadId: string, workspaceRef: WorkspaceRef | null) => void;
  setViewingAtEnd: (threadId: string, atEnd: boolean) => void;
  isViewingAtEnd: (threadId: string) => boolean;
  touch: (threadId: string) => void;
  remove: (threadId: string) => void;
  removeForAgent: (agentId: string) => string[];
}
const useThreadStoreImpl = create<ThreadStore>((set, get) => ({
  items: [],
  viewerActorId: null,
  viewingAtEnd: {},
  byId: (id) => get().items.find((item) => item.id === id),
  forAgent: (agentId) => threadsForAgent(get().items, agentId),
  latestForAgent: (agentId) => latestThread(get().forAgent(agentId)),
  hasUnreadForAgent: (agentId) =>
    get()
      .forAgent(agentId)
      .some((item) => item.unread),
  setViewerActorId: (actorId) => {
    if (get().viewerActorId === actorId) {
      return;
    }
    set({ viewerActorId: actorId });
  },
  isMuted: (threadId) => viewerMutedIn(get().byId(threadId)),
  upsert: (thread) => {
    set((state) => ({
      items: state.items.some((item) => item.id === thread.id)
        ? state.items.map((item) => (item.id === thread.id ? thread : item))
        : [...state.items, thread],
    }));
  },
  replaceOrg: (orgId, threads) => {
    set((state) => ({
      items: [...state.items.filter((item) => item.orgId !== orgId), ...threads],
    }));
  },
  markRead: (threadId) => {
    const current = get().items.find((item) => item.id === threadId);
    if (!current?.unread) {
      return;
    }
    set((state) => ({
      items: state.items.map((item) => (item.id === threadId ? { ...item, unread: false } : item)),
    }));
  },
  markUnread: (threadId) => {
    const current = get().items.find((item) => item.id === threadId);
    if (!current || current.unread || get().isMuted(threadId)) {
      return;
    }
    set((state) => ({
      items: state.items.map((item) => (item.id === threadId ? { ...item, unread: true } : item)),
    }));
  },
  setLastError: (threadId, lastError) => {
    set((state) => ({
      items: state.items.map((item) => (item.id === threadId ? { ...item, lastError } : item)),
    }));
  },
  setPinned: (threadId, pinned) => {
    set((state) => ({
      items: state.items.map((item) => (item.id === threadId ? { ...item, pinned } : item)),
    }));
  },
  setWorkspaceRef: (threadId, workspaceRef) => {
    set((state) => ({
      items: state.items.map((item) => (item.id === threadId ? { ...item, workspaceRef } : item)),
    }));
  },
  setViewingAtEnd: (threadId, atEnd) => {
    set((state) => {
      if (state.viewingAtEnd[threadId] === atEnd) {
        return state;
      }
      return {
        viewingAtEnd: { ...state.viewingAtEnd, [threadId]: atEnd },
      };
    });
  },
  isViewingAtEnd: (threadId) => Boolean(get().viewingAtEnd[threadId]),
  touch: (threadId) => {
    const now = new Date().toISOString();
    set((state) => ({
      items: state.items.map((item) =>
        item.id === threadId ? { ...item, updatedAt: now, unread: false } : item,
      ),
    }));
  },
  remove: (threadId) => {
    set((state) => {
      const { [threadId]: _, ...viewingAtEnd } = state.viewingAtEnd;
      return {
        items: state.items.filter((item) => item.id !== threadId),
        viewingAtEnd,
      };
    });
  },
  removeForAgent: (agentId) => {
    const removed = threadsForAgent(get().items, agentId).map((item) => item.id);
    const removedIds = new Set(removed);
    set((state) => {
      const viewingAtEnd = { ...state.viewingAtEnd };
      for (const id of removed) {
        delete viewingAtEnd[id];
      }
      return {
        items: state.items.filter((item) => !removedIds.has(item.id)),
        viewingAtEnd,
      };
    });
    return removed;
  },
}));

function useThreadStoreHook<T>(selector: (state: ThreadStore) => T): T {
  return usePausableStore(useThreadStoreImpl, selector);
}

export const useThreadStore = Object.assign(useThreadStoreHook, {
  getState: useThreadStoreImpl.getState,
  getInitialState: useThreadStoreImpl.getInitialState,
  setState: useThreadStoreImpl.setState,
  subscribe: useThreadStoreImpl.subscribe,
});
