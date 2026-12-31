import { useState } from 'react';
import {
  collapseAllWorkflowInlinePaths,
  EMPTY_WORKFLOW_INLINE_PREVIEW,
  expandAllWorkflowInlinePaths,
  toggleWorkflowInlinePath,
  type WorkflowInlinePreviewState,
} from '../model/workflow-inline-preview-state';

export function useWorkflowInlinePreview(drillKey: string) {
  const [previewByGraph, setPreviewByGraph] = useState<Record<string, WorkflowInlinePreviewState>>(
    {},
  );
  const preview = previewByGraph[drillKey] ?? EMPTY_WORKFLOW_INLINE_PREVIEW;
  const setPreview = (next: WorkflowInlinePreviewState) => {
    setPreviewByGraph((previous) => ({ ...previous, [drillKey]: next }));
  };
  const toggleInlineSubflow = (path: string) => {
    setPreview(toggleWorkflowInlinePath(preview, path));
  };
  const expandAllSubflows = () => {
    setPreview(expandAllWorkflowInlinePaths());
  };
  const collapseAllSubflows = () => {
    setPreview(collapseAllWorkflowInlinePaths());
  };
  return { preview, toggleInlineSubflow, expandAllSubflows, collapseAllSubflows };
}
