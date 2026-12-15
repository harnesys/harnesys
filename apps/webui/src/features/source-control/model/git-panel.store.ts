import { create } from 'zustand';

interface GitPanelState {
  focusRequest: { projectId: string; nonce: number } | null;
  requestCommitFocus: (projectId: string) => void;
  clearCommitFocus: (nonce: number) => void;
}

export const useGitPanelStore = create<GitPanelState>((set) => ({
  focusRequest: null,
  requestCommitFocus: (projectId) =>
    set((state) => ({
      focusRequest: { projectId, nonce: (state.focusRequest?.nonce ?? 0) + 1 },
    })),
  clearCommitFocus: (nonce) =>
    set((state) => (state.focusRequest?.nonce === nonce ? { focusRequest: null } : state)),
}));
