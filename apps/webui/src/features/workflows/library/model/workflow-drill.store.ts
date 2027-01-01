import { create } from 'zustand';
import type { WorkflowDrillStep } from '@/features/workflows/common';

export const EMPTY_WORKFLOW_DRILL_PATH: readonly WorkflowDrillStep[] = [];

interface WorkflowDrillState {
  byWorkflow: Record<string, WorkflowDrillStep[]>;
  setDrillPath: (workflowId: string, path: readonly WorkflowDrillStep[]) => void;
  reset: (workflowId: string) => void;
}

export const useWorkflowDrillStore = create<WorkflowDrillState>((set) => ({
  byWorkflow: {},
  setDrillPath: (workflowId, path) =>
    set((state) => ({ byWorkflow: { ...state.byWorkflow, [workflowId]: [...path] } })),
  reset: (workflowId) =>
    set((state) => {
      if (!(workflowId in state.byWorkflow)) {
        return state;
      }
      const next = { ...state.byWorkflow };
      delete next[workflowId];
      return { byWorkflow: next };
    }),
}));
