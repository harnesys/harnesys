import type { WorkflowEdge, WorkflowGraph, WorkflowNode } from '@harnesys/contracts';
import {
  resolveWorkflowInlineEdgeSelection,
  resolveWorkflowInlineSelection,
  type WorkflowCanvasEdge,
  type WorkflowCanvasNode,
  type WorkflowInlineCanvasResult,
  type WorkflowInlineEdgeSelection,
  type WorkflowInlineGroup,
  type WorkflowInlineSelection,
} from '@/features/workflows/common';

export interface WorkflowEditorCanvasState {
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
  selection: WorkflowInlineSelection | null;
  edgeSelection: WorkflowInlineEdgeSelection | null;
  selectedRootNode: WorkflowNode | null;
  selectedRootEdge: WorkflowEdge | null;
  inlineNodeSelection: WorkflowInlineSelection | undefined;
  inlineEdgeSelection: WorkflowInlineEdgeSelection | undefined;
  focusGroup: WorkflowInlineGroup | null;
}

export function resolveWorkflowEditorCanvasState(input: {
  graph: WorkflowGraph;
  canvas: WorkflowInlineCanvasResult;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  activeNodeId: string | null;
}): WorkflowEditorCanvasState {
  const { graph, canvas, selectedNodeId, selectedEdgeId, activeNodeId } = input;
  const nodes: WorkflowCanvasNode[] = canvas.nodes.map((node) => ({
    ...node,
    selected: node.id === selectedNodeId,
    data: activeNodeId === node.id ? { ...node.data, active: true } : node.data,
  }));
  const edges: WorkflowCanvasEdge[] = canvas.edges.map((edge) => ({
    ...edge,
    selected: edge.id === selectedEdgeId,
  }));
  const selection = resolveWorkflowInlineSelection(canvas.model, selectedNodeId);
  const edgeSelection = resolveWorkflowInlineEdgeSelection(canvas.model, selectedEdgeId);
  const selectedRootNode =
    selection !== null && selection.node.depth === 0
      ? (graph.nodes.find((node) => node.id === selection.node.node.id) ?? null)
      : null;
  const selectedRootEdge =
    edgeSelection !== null && !edgeSelection.readOnly
      ? (graph.edges.find((edge) => edge.id === edgeSelection.edge.edge.id) ?? null)
      : null;
  const inlineNodeSelection =
    selection !== null && selection.node.depth > 0 ? selection : undefined;
  const inlineEdgeSelection = edgeSelection?.readOnly ? edgeSelection : undefined;
  const focusGroup =
    canvas.focus.focusGroupId === null
      ? null
      : (canvas.model.groups.find((group) => group.id === canvas.focus.focusGroupId) ?? null);
  return {
    nodes,
    edges,
    selection,
    edgeSelection,
    selectedRootNode,
    selectedRootEdge,
    inlineNodeSelection,
    inlineEdgeSelection,
    focusGroup,
  };
}
