import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { WORKFLOWS_FILTER_STORAGE_KEY } from '@/shared/config/constants';

interface WorkflowsFilterState {
  workflowsExpanded: boolean;
  threadsExpanded: boolean;
  showArchivedWorkflows: boolean;
  showArchivedRuns: boolean;
  showArchivedThreads: boolean;
  toggleWorkflowsExpanded: () => void;
  toggleThreadsExpanded: () => void;
  toggleShowArchivedWorkflows: () => void;
  toggleShowArchivedRuns: () => void;
  toggleShowArchivedThreads: () => void;
}

const DEFAULTS = {
  workflowsExpanded: true,
  threadsExpanded: true,
  showArchivedWorkflows: false,
  showArchivedRuns: false,
  showArchivedThreads: false,
} as const;

export const useWorkflowsFilter = create<WorkflowsFilterState>()(
  persist(
    (set) => ({
      ...DEFAULTS,
      toggleWorkflowsExpanded: () =>
        set((state) => ({ workflowsExpanded: !state.workflowsExpanded })),
      toggleThreadsExpanded: () => set((state) => ({ threadsExpanded: !state.threadsExpanded })),
      toggleShowArchivedWorkflows: () =>
        set((state) => ({ showArchivedWorkflows: !state.showArchivedWorkflows })),
      toggleShowArchivedRuns: () =>
        set((state) => ({ showArchivedRuns: !state.showArchivedRuns })),
      toggleShowArchivedThreads: () =>
        set((state) => ({ showArchivedThreads: !state.showArchivedThreads })),
    }),
    {
      name: WORKFLOWS_FILTER_STORAGE_KEY,
      version: 2,
      migrate: (persisted) => {
        const state = (persisted ?? {}) as Partial<WorkflowsFilterState>;
        return {
          ...DEFAULTS,
          workflowsExpanded: state.workflowsExpanded ?? DEFAULTS.workflowsExpanded,
          threadsExpanded: state.threadsExpanded ?? DEFAULTS.threadsExpanded,
        } as WorkflowsFilterState;
      },
      partialize: (state) => ({
        workflowsExpanded: state.workflowsExpanded,
        threadsExpanded: state.threadsExpanded,
        showArchivedWorkflows: state.showArchivedWorkflows,
        showArchivedRuns: state.showArchivedRuns,
        showArchivedThreads: state.showArchivedThreads,
      }),
    },
  ),
);
