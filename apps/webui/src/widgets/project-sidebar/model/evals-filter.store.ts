import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { EVALS_FILTER_STORAGE_KEY } from '@/shared/config/constants';

interface EvalsFilterState {
  benchesExpanded: boolean;
  threadsExpanded: boolean;
  toggleBenchesExpanded: () => void;
  toggleThreadsExpanded: () => void;
}

export const useEvalsFilter = create<EvalsFilterState>()(
  persist(
    (set) => ({
      benchesExpanded: true,
      threadsExpanded: true,
      toggleBenchesExpanded: () => set((state) => ({ benchesExpanded: !state.benchesExpanded })),
      toggleThreadsExpanded: () => set((state) => ({ threadsExpanded: !state.threadsExpanded })),
    }),
    {
      name: EVALS_FILTER_STORAGE_KEY,
      version: 2,
      migrate: (persisted) => {
        const state = (persisted ?? {}) as Partial<EvalsFilterState> & {
          showArchived?: boolean;
        };
        return {
          benchesExpanded: state.benchesExpanded ?? true,
          threadsExpanded: state.threadsExpanded ?? true,
        } as EvalsFilterState;
      },
      partialize: (state) => ({
        benchesExpanded: state.benchesExpanded,
        threadsExpanded: state.threadsExpanded,
      }),
    },
  ),
);
