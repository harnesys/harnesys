import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { EVALS_FILTER_STORAGE_KEY } from '@/shared/config/constants';

interface EvalsFilterState {
  showArchived: boolean;
  toggleShowArchived: () => void;
}

export const useEvalsFilter = create<EvalsFilterState>()(
  persist(
    (set) => ({
      showArchived: false,
      toggleShowArchived: () => set((state) => ({ showArchived: !state.showArchived })),
    }),
    {
      name: EVALS_FILTER_STORAGE_KEY,
      partialize: (state) => ({ showArchived: state.showArchived }),
    },
  ),
);
