export interface WorkflowInlinePreviewState {
  expandAll: boolean;
  expanded: readonly string[];
  collapsed: readonly string[];
}

export const EMPTY_WORKFLOW_INLINE_PREVIEW: WorkflowInlinePreviewState = {
  expandAll: false,
  expanded: [],
  collapsed: [],
};

export function isWorkflowInlinePathExpanded(
  state: WorkflowInlinePreviewState,
  path: string,
): boolean {
  if (state.collapsed.includes(path)) {
    return false;
  }
  if (state.expanded.includes(path)) {
    return true;
  }
  return state.expandAll;
}

export function toggleWorkflowInlinePath(
  state: WorkflowInlinePreviewState,
  path: string,
): WorkflowInlinePreviewState {
  if (isWorkflowInlinePathExpanded(state, path)) {
    return {
      expandAll: state.expandAll,
      expanded: state.expanded.filter((entry) => entry !== path),
      collapsed: [...new Set([...state.collapsed, path])],
    };
  }
  return {
    expandAll: state.expandAll,
    expanded: [...new Set([...state.expanded, path])],
    collapsed: state.collapsed.filter((entry) => entry !== path),
  };
}

export function expandAllWorkflowInlinePaths(): WorkflowInlinePreviewState {
  return { expandAll: true, expanded: [], collapsed: [] };
}

export function collapseAllWorkflowInlinePaths(): WorkflowInlinePreviewState {
  return { expandAll: false, expanded: [], collapsed: [] };
}
