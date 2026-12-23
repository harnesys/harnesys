import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { WORKFLOWS_FILTER_STORAGE_KEY } from '@/shared/config/constants';

interface WorkflowsFilterState {
  workflowsExpanded: boolean;
  threadsExpanded: boolean;
  toggleWorkflowsExpanded: () => void;
  toggleThreadsExpanded: () => void;
}

export const useWorkflowsFilter = create<WorkflowsFilterState>()(
  persist(
    (set) => ({
      workflowsExpanded: true,
      threadsExpanded: true,
      toggleWorkflowsExpanded: () =>
        set((state) => ({ workflowsExpanded: !state.workflowsExpanded })),
      toggleThreadsExpanded: () => set((state) => ({ threadsExpanded: !state.threadsExpanded })),
    }),
    {
      name: WORKFLOWS_FILTER_STORAGE_KEY,
      partialize: (state) => ({
        workflowsExpanded: state.workflowsExpanded,
        threadsExpanded: state.threadsExpanded,
      }),
    },
  ),
);
