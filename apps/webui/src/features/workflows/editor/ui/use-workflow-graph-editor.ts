import type { WorkflowNode, WorkflowNodeType, WorkflowSpec } from '@harnesys/contracts';
import { type Connection, type EdgeChange, type NodeChange, useReactFlow } from '@xyflow/react';
import { type DragEvent as ReactDragEvent, useEffect, useState } from 'react';
import {
  buildWorkflowInlineCanvas,
  drillBreadcrumbs,
  drillPathKey,
  drillTargetsForNode,
  resolveWorkflowInlineEdgeSelection,
  resolveWorkflowInlineSelection,
  type WorkflowCanvasEdge,
  type WorkflowCanvasIssueInput,
  type WorkflowCanvasNode,
  type WorkflowDrillStep,
  type WorkflowPoint,
  type WorkflowRankdir,
  type WorkflowSubflowCatalog,
} from '@/features/workflows/common';
import { toast } from '@/shared/ui/toast';
import {
  defaultWorkflowNode,
  nextWorkflowNodeId,
  WORKFLOW_NODE_CATALOG,
} from '../model/workflow-catalog';
import {
  addWorkflowEdge,
  addWorkflowNode,
  autoArrangeWorkflowAtPath,
  availableWorkflowVariables,
  removeWorkflowEdge,
  removeWorkflowNode,
  setWorkflowNodePosition,
  updateWorkflowEdgeLabel,
  updateWorkflowNode,
  updateWorkflowSpecGraph,
  workflowGraphAtPath,
} from '../model/workflow-editor-model';
import type { WorkflowAgentOption } from '../model/workflow-editor-types';
import { WORKFLOW_GRAPH_DND_TYPE } from './workflow-graph-palette';

export interface UseWorkflowGraphEditorInput {
  workflowId?: string;
  spec: WorkflowSpec;
  onChange: (spec: WorkflowSpec) => void;
  issues: readonly WorkflowCanvasIssueInput[];
  agents: readonly WorkflowAgentOption[];
  subflowCatalog?: WorkflowSubflowCatalog;
  onOpenWorkflow?: (workflowId: string, versionId?: string) => void;
}

export function isWorkflowNodeType(value: string): value is WorkflowNodeType {
  return WORKFLOW_NODE_CATALOG.some((entry) => entry.type === value);
}

export function useWorkflowGraphEditor({
  workflowId,
  spec,
  onChange,
  issues,
  agents,
  subflowCatalog,
  onOpenWorkflow,
}: UseWorkflowGraphEditorInput) {
  const { screenToFlowPosition, fitView } = useReactFlow();
  const [drillPath, setDrillPath] = useState<WorkflowDrillStep[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [mode, setMode] = useState<'canvas' | 'json'>('canvas');
  const [rankdir, setRankdir] = useState<WorkflowRankdir>('LR');
  const [dragPositions, setDragPositions] = useState<Record<string, WorkflowPoint>>({});
  const [collapsedByGraph, setCollapsedByGraph] = useState<Record<string, string[]>>({});
  useEffect(() => {
    if (workflowGraphAtPath(spec, drillPath) === null) {
      setDrillPath([]);
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
    }
  }, [drillPath, spec]);
  const drillKey = drillPathKey(drillPath);
  const currentGraph = workflowGraphAtPath(spec, drillPath) ?? spec.graph;
  const collapsed = collapsedByGraph[drillKey] ?? [];
  const currentIssues = issues.filter(
    (issue) =>
      issue.nodeId !== undefined && currentGraph.nodes.some((node) => node.id === issue.nodeId),
  );
  const canvas = buildWorkflowInlineCanvas({
    graph: currentGraph,
    rankdir,
    positions: dragPositions,
    useSavedPositions: true,
    ...(subflowCatalog === undefined ? {} : { catalog: subflowCatalog }),
    ...(workflowId === undefined ? {} : { rootWorkflowId: workflowId }),
    collapsed,
    issues: currentIssues,
    selectedNodeId,
  });
  const nodes: WorkflowCanvasNode[] = canvas.nodes.map((node) => ({
    ...node,
    selected: node.id === selectedNodeId,
  }));
  const edges: WorkflowCanvasEdge[] = canvas.edges.map((edge) => ({
    ...edge,
    selected: edge.id === selectedEdgeId,
  }));
  const selection = resolveWorkflowInlineSelection(canvas.model, selectedNodeId);
  const edgeSelection = resolveWorkflowInlineEdgeSelection(canvas.model, selectedEdgeId);
  const selectedRootNode =
    selection !== null && selection.node.depth === 0
      ? (currentGraph.nodes.find((node) => node.id === selection.node.node.id) ?? null)
      : null;
  const selectedRootEdge =
    edgeSelection !== null && !edgeSelection.readOnly
      ? (currentGraph.edges.find((edge) => edge.id === edgeSelection.edge.edge.id) ?? null)
      : null;
  const inlineNodeSelection =
    selection !== null && selection.node.depth > 0 ? selection : undefined;
  const inlineEdgeSelection = edgeSelection?.readOnly ? edgeSelection : undefined;
  const crumbs = drillBreadcrumbs(spec.graph, drillPath, spec.meta.name || 'Workflow');
  const drillTargets = selectedRootNode === null ? [] : drillTargetsForNode(selectedRootNode);
  const variables = availableWorkflowVariables(spec, drillPath);
  const focusGroup =
    canvas.focus.focusGroupId === null
      ? null
      : (canvas.model.groups.find((group) => group.id === canvas.focus.focusGroupId) ?? null);

  const clearSelection = () => {
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
  };
  const selectNode = (nodeId: string | null) => {
    setSelectedNodeId(nodeId);
    setSelectedEdgeId(null);
  };
  const selectEdge = (edgeId: string | null) => {
    setSelectedEdgeId(edgeId);
    setSelectedNodeId(null);
  };
  const setGraphCollapsed = (update: (current: string[]) => string[]) => {
    setCollapsedByGraph((previous) => ({
      ...previous,
      [drillKey]: update(previous[drillKey] ?? []),
    }));
  };
  const toggleInlineSubflow = (path: string) => {
    setGraphCollapsed((current) =>
      current.includes(path) ? current.filter((key) => key !== path) : [...current, path],
    );
  };
  const expandAllSubflows = () => {
    setGraphCollapsed(() => []);
  };
  const collapseAllSubflows = () => {
    const ids = canvas.model.nodes
      .filter(
        (entry) => entry.node.type === 'subflow' && entry.subflow?.availability === 'available',
      )
      .map((entry) => entry.id);
    setGraphCollapsed((current) => [...new Set([...current, ...ids])]);
  };
  useEffect(() => {
    if (canvas.focus.focusGroupId === null) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSelectedNodeId(null);
        setSelectedEdgeId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canvas.focus.focusGroupId]);

  const drillInto = (step: WorkflowDrillStep) => {
    setDrillPath((current) => [...current, step]);
    clearSelection();
  };
  const handleNodesChange = (changes: NodeChange<WorkflowCanvasNode>[]) => {
    const rootIds = new Set(currentGraph.nodes.map((node) => node.id));
    for (const change of changes) {
      if (change.type === 'position' && change.position !== undefined) {
        if (!rootIds.has(change.id)) {
          continue;
        }
        if (change.dragging === true) {
          setDragPositions((current) => ({
            ...current,
            [change.id]: change.position as WorkflowPoint,
          }));
        } else {
          setDragPositions((current) => {
            const next = { ...current };
            delete next[change.id];
            return next;
          });
          onChange(setWorkflowNodePosition(spec, drillPath, change.id, change.position));
        }
      } else if (change.type === 'remove') {
        if (!rootIds.has(change.id)) {
          continue;
        }
        onChange(removeWorkflowNode(spec, drillPath, change.id));
        if (selectedNodeId === change.id) {
          setSelectedNodeId(null);
        }
      }
    }
  };
  const handleEdgesChange = (changes: EdgeChange<WorkflowCanvasEdge>[]) => {
    const rootIds = new Set(currentGraph.edges.map((edge) => edge.id));
    for (const change of changes) {
      if (change.type === 'remove' && rootIds.has(change.id)) {
        onChange(removeWorkflowEdge(spec, drillPath, change.id));
        if (selectedEdgeId === change.id) {
          setSelectedEdgeId(null);
        }
      }
    }
  };
  const handleConnect = (connection: Connection) => {
    const sourceHandle = connection.sourceHandle;
    if (!connection.source || !connection.target || !sourceHandle) {
      return;
    }
    if (
      !currentGraph.nodes.some((node) => node.id === connection.source) ||
      !currentGraph.nodes.some((node) => node.id === connection.target)
    ) {
      return;
    }
    const result = addWorkflowEdge(
      currentGraph,
      connection.source,
      sourceHandle,
      connection.target,
    );
    if (!result.ok) {
      toast.add({ title: 'Cannot connect nodes', description: result.error, type: 'error' });
      return;
    }
    onChange(updateWorkflowSpecGraph(spec, drillPath, () => result.graph));
    setSelectedEdgeId(result.edge.id);
    setSelectedNodeId(null);
  };
  const addNode = (type: WorkflowNodeType, position?: WorkflowPoint) => {
    const id = nextWorkflowNodeId(
      type,
      currentGraph.nodes.map((node) => node.id),
    );
    const node = defaultWorkflowNode(type, id, {
      ...(agents[0] === undefined ? {} : { agentId: agents[0].id }),
    });
    const fallback: WorkflowPoint = {
      x: 120 + currentGraph.nodes.length * 28,
      y: 100 + currentGraph.nodes.length * 22,
    };
    onChange(addWorkflowNode(spec, drillPath, node, position ?? fallback));
    selectNode(id);
  };
  const handleDrop = (event: ReactDragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const raw = event.dataTransfer.getData(WORKFLOW_GRAPH_DND_TYPE);
    if (!isWorkflowNodeType(raw)) {
      return;
    }
    const position = screenToFlowPosition({ x: event.clientX, y: event.clientY });
    addNode(raw, position);
  };
  const autoLayout = () => {
    onChange(autoArrangeWorkflowAtPath(spec, drillPath, rankdir));
    setDragPositions({});
  };
  const fitCanvas = () => {
    void fitView({ padding: 0.2, duration: 200 });
  };
  const onEdgeLabelChange = (label: string | undefined) => {
    if (selectedRootEdge === null) {
      return;
    }
    onChange(updateWorkflowEdgeLabel(spec, drillPath, selectedRootEdge.id, label));
  };
  const onEdgeDelete = () => {
    if (selectedRootEdge === null) {
      return;
    }
    onChange(removeWorkflowEdge(spec, drillPath, selectedRootEdge.id));
    setSelectedEdgeId(null);
  };
  const onNodeChange = (next: WorkflowNode) => {
    if (selectedRootNode === null) {
      return;
    }
    onChange(updateWorkflowNode(spec, drillPath, selectedRootNode.id, () => next));
  };
  const onNodeDelete = () => {
    if (selectedRootNode === null) {
      return;
    }
    onChange(removeWorkflowNode(spec, drillPath, selectedRootNode.id));
    setSelectedNodeId(null);
  };
  return {
    drillPath,
    drillKey,
    setDrillPath,
    mode,
    setMode,
    rankdir,
    setRankdir,
    currentGraph,
    nodes,
    edges,
    canvas,
    selectedRootNode,
    selectedRootEdge,
    inlineNodeSelection,
    inlineEdgeSelection,
    crumbs,
    drillTargets,
    variables,
    focusGroup,
    clearSelection,
    selectNode,
    selectEdge,
    toggleInlineSubflow,
    expandAllSubflows,
    collapseAllSubflows,
    drillInto,
    handleNodesChange,
    handleEdgesChange,
    handleConnect,
    addNode,
    handleDrop,
    autoLayout,
    fitCanvas,
    onEdgeLabelChange,
    onEdgeDelete,
    onNodeChange,
    onNodeDelete,
    onOpenWorkflow,
  };
}
