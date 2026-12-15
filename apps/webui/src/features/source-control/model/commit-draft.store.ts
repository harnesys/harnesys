import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { SOURCE_CONTROL_DRAFT_STORAGE_KEY } from '@/shared/config/constants';

interface CommitDraftState {
  messages: Record<string, string>;
  setMessage: (projectId: string, message: string) => void;
  clearMessage: (projectId: string) => void;
}

export const useCommitDraftStore = create<CommitDraftState>()(
  persist(
    (set) => ({
      messages: {},
      setMessage: (projectId, message) =>
        set((state) => ({ messages: { ...state.messages, [projectId]: message } })),
      clearMessage: (projectId) =>
        set((state) => {
          if (!Object.hasOwn(state.messages, projectId)) {
            return state;
          }
          const { [projectId]: _removed, ...messages } = state.messages;
          return { messages };
        }),
    }),
    {
      name: SOURCE_CONTROL_DRAFT_STORAGE_KEY,
      partialize: (state) => ({ messages: state.messages }),
    },
  ),
);
