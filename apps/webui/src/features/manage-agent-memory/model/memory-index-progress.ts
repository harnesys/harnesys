import { create } from 'zustand';

export interface MemoryIndexProgress {
  done: number;
  total: number;
  failed: number;
}

interface MemoryIndexState {
  progress: Record<string, MemoryIndexProgress | undefined>;
  setProgress(orgId: string, agentName: string, progress: MemoryIndexProgress | null): void;
}

function progressKey(orgId: string, agentName: string): string {
  return `${orgId}:${agentName}`;
}

export const useMemoryIndexStore = create<MemoryIndexState>()((set) => ({
  progress: {},
  setProgress: (orgId, agentName, progress) =>
    set((state) => ({
      progress: { ...state.progress, [progressKey(orgId, agentName)]: progress ?? undefined },
    })),
}));
