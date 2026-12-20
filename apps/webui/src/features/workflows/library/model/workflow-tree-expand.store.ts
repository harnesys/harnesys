import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { toggleWorkflowTreeCollapsed } from './workflow-tree';

export const WORKFLOW_TREE_EXPAND_STORAGE_KEY = 'harnesys.workflows-tree-expand';

interface WorkflowTreeExpandState {
  collapsedKeys: string[];
  toggleCollapsed: (key: string) => void;
  expandAll: () => void;
  collapseKeys: (keys: readonly string[]) => void;
}

export const useWorkflowTreeExpand = create<WorkflowTreeExpandState>()(
  persist(
    (set) => ({
      collapsedKeys: [],
      toggleCollapsed: (key) =>
        set((state) => ({
          collapsedKeys: toggleWorkflowTreeCollapsed(state.collapsedKeys, key),
        })),
      expandAll: () => set({ collapsedKeys: [] }),
      collapseKeys: (keys) =>
        set((state) => ({
          collapsedKeys: [...new Set([...state.collapsedKeys, ...keys])],
        })),
    }),
    {
      name: WORKFLOW_TREE_EXPAND_STORAGE_KEY,
      partialize: (state) => ({ collapsedKeys: state.collapsedKeys }),
    },
  ),
);
