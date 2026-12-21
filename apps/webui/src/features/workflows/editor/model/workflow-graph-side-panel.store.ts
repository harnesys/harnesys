import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export const WORKFLOW_SIDE_PANEL_MIN_WIDTH = 240;
export const WORKFLOW_SIDE_PANEL_DEFAULT_WIDTH = 300;
export const WORKFLOW_SIDE_PANEL_MAX_WIDTH = 720;

interface WorkflowGraphSidePanelState {
  width: number;
  collapsed: boolean;
  setWidth: (width: number) => void;
  setCollapsed: (collapsed: boolean) => void;
  toggleCollapsed: () => void;
}

export const useWorkflowGraphSidePanelStore = create<WorkflowGraphSidePanelState>()(
  persist(
    (set) => ({
      width: WORKFLOW_SIDE_PANEL_DEFAULT_WIDTH,
      collapsed: false,
      setWidth: (width) => set({ width }),
      setCollapsed: (collapsed) => set({ collapsed }),
      toggleCollapsed: () => set((state) => ({ collapsed: !state.collapsed })),
    }),
    {
      name: 'harnesys.workflow-graph-side-panel',
      partialize: (state) => ({ width: state.width, collapsed: state.collapsed }),
    },
  ),
);
