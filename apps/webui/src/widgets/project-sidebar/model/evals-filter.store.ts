import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { EVALS_FILTER_STORAGE_KEY } from '@/shared/config/constants';

interface EvalsFilterState {
  showArchived: boolean;
  benchesExpanded: boolean;
  threadsExpanded: boolean;
  toggleShowArchived: () => void;
  toggleBenchesExpanded: () => void;
  toggleThreadsExpanded: () => void;
}

export const useEvalsFilter = create<EvalsFilterState>()(
  persist(
    (set) => ({
      showArchived: false,
      benchesExpanded: true,
      threadsExpanded: true,
      toggleShowArchived: () => set((state) => ({ showArchived: !state.showArchived })),
      toggleBenchesExpanded: () => set((state) => ({ benchesExpanded: !state.benchesExpanded })),
      toggleThreadsExpanded: () => set((state) => ({ threadsExpanded: !state.threadsExpanded })),
    }),
    {
      name: EVALS_FILTER_STORAGE_KEY,
      partialize: (state) => ({
        showArchived: state.showArchived,
        benchesExpanded: state.benchesExpanded,
        threadsExpanded: state.threadsExpanded,
      }),
    },
  ),
);
