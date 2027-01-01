import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { WORKFLOWS_FILTER_STORAGE_KEY } from '@/shared/config/constants';

interface WorkflowsFilterState {
  workflowsExpanded: boolean;
  runsExpanded: boolean;
  threadsExpanded: boolean;
  showArchivedWorkflows: boolean;
  showArchivedRuns: boolean;
  showArchivedThreads: boolean;
  toggleWorkflowsExpanded: () => void;
  toggleRunsExpanded: () => void;
  toggleThreadsExpanded: () => void;
  toggleShowArchivedWorkflows: () => void;
  toggleShowArchivedRuns: () => void;
  toggleShowArchivedThreads: () => void;
}

const DEFAULTS = {
  workflowsExpanded: true,
  runsExpanded: true,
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
      toggleRunsExpanded: () => set((state) => ({ runsExpanded: !state.runsExpanded })),
      toggleThreadsExpanded: () => set((state) => ({ threadsExpanded: !state.threadsExpanded })),
      toggleShowArchivedWorkflows: () =>
        set((state) => ({ showArchivedWorkflows: !state.showArchivedWorkflows })),
      toggleShowArchivedRuns: () => set((state) => ({ showArchivedRuns: !state.showArchivedRuns })),
      toggleShowArchivedThreads: () =>
        set((state) => ({ showArchivedThreads: !state.showArchivedThreads })),
    }),
    {
      name: WORKFLOWS_FILTER_STORAGE_KEY,
      version: 4,
      migrate: (persisted) => {
        const state = (persisted ?? {}) as Partial<WorkflowsFilterState>;
        return {
          ...DEFAULTS,
          // v3 could hide the whole Workflows group when it was collapsed with an
          // empty cache; restore the default so definitions load after upgrade.
          workflowsExpanded: DEFAULTS.workflowsExpanded,
          runsExpanded: state.runsExpanded ?? DEFAULTS.runsExpanded,
          threadsExpanded: state.threadsExpanded ?? DEFAULTS.threadsExpanded,
        } as WorkflowsFilterState;
      },
      partialize: (state) => ({
        workflowsExpanded: state.workflowsExpanded,
        runsExpanded: state.runsExpanded,
        threadsExpanded: state.threadsExpanded,
        showArchivedWorkflows: state.showArchivedWorkflows,
        showArchivedRuns: state.showArchivedRuns,
        showArchivedThreads: state.showArchivedThreads,
      }),
    },
  ),
);
