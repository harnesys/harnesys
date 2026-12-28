import { create } from 'zustand';

interface GitPanelState {
  focusRequest: { projectId: string; worktreeId?: string; nonce: number } | null;
  requestCommitFocus: (projectId: string, worktreeId?: string) => void;
  clearCommitFocus: (nonce: number) => void;
}

export const useGitPanelStore = create<GitPanelState>((set) => ({
  focusRequest: null,
  requestCommitFocus: (projectId, worktreeId) =>
    set((state) => ({
      focusRequest: {
        projectId,
        ...(worktreeId ? { worktreeId } : {}),
        nonce: (state.focusRequest?.nonce ?? 0) + 1,
      },
    })),
  clearCommitFocus: (nonce) =>
    set((state) => (state.focusRequest?.nonce === nonce ? { focusRequest: null } : state)),
}));
