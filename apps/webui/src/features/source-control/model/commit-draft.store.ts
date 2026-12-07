import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { SOURCE_CONTROL_DRAFT_STORAGE_KEY } from '@/shared/config/constants';

interface CommitDraftState {
  messages: Record<string, string>;
  setMessage: (projectId: string, message: string) => void;
}

export const useCommitDraftStore = create<CommitDraftState>()(
  persist(
    (set) => ({
      messages: {},
      setMessage: (projectId, message) =>
        set((state) => ({ messages: { ...state.messages, [projectId]: message } })),
    }),
    {
      name: SOURCE_CONTROL_DRAFT_STORAGE_KEY,
      partialize: (state) => ({ messages: state.messages }),
    },
  ),
);
