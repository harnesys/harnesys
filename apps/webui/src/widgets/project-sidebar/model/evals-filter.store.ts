import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { EVALS_FILTER_STORAGE_KEY } from '@/shared/config/constants';

interface EvalsFilterState {
  showArchived: boolean;
  expanded: boolean;
  toggleShowArchived: () => void;
  toggleExpanded: () => void;
}

export const useEvalsFilter = create<EvalsFilterState>()(
  persist(
    (set) => ({
      showArchived: false,
      expanded: true,
      toggleShowArchived: () => set((state) => ({ showArchived: !state.showArchived })),
      toggleExpanded: () => set((state) => ({ expanded: !state.expanded })),
    }),
    {
      name: EVALS_FILTER_STORAGE_KEY,
      partialize: (state) => ({ showArchived: state.showArchived, expanded: state.expanded }),
    },
  ),
);
