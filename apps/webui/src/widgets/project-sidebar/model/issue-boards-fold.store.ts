import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { ISSUE_BOARDS_FOLD_STORAGE_KEY } from '@/shared/config/constants';

interface IssueBoardsFoldState {
  expanded: boolean;
  toggleExpanded: () => void;
}

export const useIssueBoardsFold = create<IssueBoardsFoldState>()(
  persist(
    (set) => ({
      expanded: true,
      toggleExpanded: () => set((state) => ({ expanded: !state.expanded })),
    }),
    {
      name: ISSUE_BOARDS_FOLD_STORAGE_KEY,
      partialize: (state) => ({ expanded: state.expanded }),
    },
  ),
);
