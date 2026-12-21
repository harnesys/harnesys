import type { WorkflowSpec, WorkflowStep } from '@harnesys/contracts';
import {
  findWorkflowNode,
  type WorkflowCanvasEdgeOverlay,
  type WorkflowDrillStep,
  type WorkflowNodeOverlay,
  workflowNodeLabel,
} from '@/features/workflows/common';
import { type RunActiveNode, resolveRunActiveNode } from '../../runs/model/run-active-node';
import { buildRunGraphOverlays } from '../../runs/model/run-overlays';
import { resolveRunGraphScope } from '../../runs/model/run-paths';

export interface WorkflowEditorLiveView {
  overlays: Record<string, WorkflowNodeOverlay>;
  edgeOverlays: Record<string, WorkflowCanvasEdgeOverlay>;
  activeNode: RunActiveNode | null;
  activeNodeLabel: string | null;
}

const EMPTY_LIVE_VIEW: WorkflowEditorLiveView = {
  overlays: {},
  edgeOverlays: {},
  activeNode: null,
  activeNodeLabel: null,
};

export function buildWorkflowEditorLiveView(input: {
  spec: WorkflowSpec;
  drillPath: readonly WorkflowDrillStep[];
  steps: readonly WorkflowStep[];
  active: boolean;
  now?: number;
}): WorkflowEditorLiveView {
  if (!input.active) {
    return EMPTY_LIVE_VIEW;
  }
  const scope = resolveRunGraphScope(input.spec.graph, input.drillPath);
  if (scope === null) {
    return EMPTY_LIVE_VIEW;
  }
  const result = buildRunGraphOverlays({
    graph: scope.graph,
    scope,
    steps: input.steps,
    now: input.now ?? Date.now(),
  });
  const activeNode = resolveRunActiveNode({
    graph: scope.graph,
    overlays: result.overlays,
    matches: result.matches,
    steps: input.steps,
  });
  const source = activeNode === null ? null : findWorkflowNode(scope.graph, activeNode.nodeId);
  return {
    overlays: result.overlays,
    edgeOverlays: result.edgeOverlays,
    activeNode,
    activeNodeLabel: source === null ? null : workflowNodeLabel(source),
  };
}
