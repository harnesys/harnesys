import { create } from 'zustand';

interface CompactingStore {
  byThread: Record<string, true>;
  begin(threadId: string, controller?: AbortController): boolean;
  setRun(threadId: string, runId: string): void;
  runOf(threadId: string): string | undefined;
  end(threadId: string): void;
  abort(threadId: string): void;
  isCompacting(threadId: string): boolean;
}
const controllers = new Map<string, AbortController>();
const runs = new Map<string, string>();
export const useCompactingStore = create<CompactingStore>((set, get) => ({
  byThread: {},
  begin(threadId, controller) {
    if (get().byThread[threadId]) {
      controller?.abort();
      return false;
    }
    if (controller) {
      controllers.set(threadId, controller);
    }
    set((state) => ({
      byThread: { ...state.byThread, [threadId]: true },
    }));
    return true;
  },
  setRun(threadId, runId) {
    if (get().byThread[threadId]) {
      runs.set(threadId, runId);
    }
  },
  runOf(threadId) {
    return runs.get(threadId);
  },
  end(threadId) {
    controllers.delete(threadId);
    runs.delete(threadId);
    set((state) => {
      if (!state.byThread[threadId]) {
        return state;
      }
      const { [threadId]: _, ...rest } = state.byThread;
      return { byThread: rest };
    });
  },
  abort(threadId) {
    controllers.get(threadId)?.abort();
  },
  isCompacting(threadId) {
    return Boolean(get().byThread[threadId]);
  },
}));
