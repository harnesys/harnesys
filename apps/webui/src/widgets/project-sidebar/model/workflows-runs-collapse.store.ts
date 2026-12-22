import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { toggleWorkflowTreeCollapsed } from '@/features/workflows/library';

export const WORKFLOW_RUNS_COLLAPSE_STORAGE_KEY = 'harnesys.workflows-runs-collapsed';

interface WorkflowRunsCollapseState {
  collapsedKeys: string[];
  toggleCollapsed: (key: string) => void;
}

export const useWorkflowRunsCollapse = create<WorkflowRunsCollapseState>()(
  persist(
    (set) => ({
      collapsedKeys: [],
      toggleCollapsed: (key) =>
        set((state) => ({
          collapsedKeys: toggleWorkflowTreeCollapsed(state.collapsedKeys, key),
        })),
    }),
    {
      name: WORKFLOW_RUNS_COLLAPSE_STORAGE_KEY,
      partialize: (state) => ({ collapsedKeys: state.collapsedKeys }),
    },
  ),
);
