// biome-ignore-all lint/style/noExcessiveLinesPerFile: graph editor state keeps inline preview, live view and drill wiring together
import type { WorkflowNode, WorkflowNodeType, WorkflowSpec } from '@harnesys/contracts';
import { type Connection, type EdgeChange, type NodeChange, useReactFlow } from '@xyflow/react';
import { type DragEvent as ReactDragEvent, useEffect, useState } from 'react';
import {
  buildWorkflowInlineCanvas,
  drillBreadcrumbs,
  drillPathKey,
  drillTargetsForNode,
  type WorkflowCanvasEdge,
  type WorkflowCanvasIssueInput,
  type WorkflowCanvasNode,
  type WorkflowDrillStep,
  type WorkflowPoint,
  type WorkflowRankdir,
  type WorkflowSubflowCatalog,
} from '@/features/workflows/common';
import { EMPTY_WORKFLOW_DRILL_PATH, useWorkflowDrillStore } from '@/features/workflows/library';
import { toast } from '@/shared/ui/toast';
import {
  useWorkflowEditorLiveView,
  type WorkflowGraphEditorLiveInput,
} from '../model/use-workflow-editor-live-view';
import { createWorkflowNodeForAdd, isWorkflowNodeType } from '../model/workflow-catalog';
import { resolveWorkflowEditorCanvasState } from '../model/workflow-editor-canvas-state';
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
import type { WorkflowAgentOption, WorkflowOption } from '../model/workflow-editor-types';
import {
  resolveWorkflowValidationIssueLocation,
  scopeWorkflowIssuesToGraph,
} from '../model/workflow-validation';
import { useWorkflowInlinePreview } from './use-workflow-inline-preview';
import { WORKFLOW_GRAPH_DND_TYPE } from './workflow-graph-node-toolbar';
export interface UseWorkflowGraphEditorInput {
  workflowId?: string;
  spec: WorkflowSpec;
  onChange: (spec: WorkflowSpec) => void;
  issues: readonly WorkflowCanvasIssueInput[];
  agents: readonly WorkflowAgentOption[];
  workflowOptions: readonly WorkflowOption[];
  subflowCatalog?: WorkflowSubflowCatalog;
  onOpenWorkflow?: (
    workflowId: string,
    versionId?: string,
    drillPath?: readonly WorkflowDrillStep[],
  ) => void;
  live?: WorkflowGraphEditorLiveInput;
}
export function useWorkflowGraphEditor({
  workflowId,
  spec,
  onChange,
  issues,
  agents,
  workflowOptions,
  subflowCatalog,
  onOpenWorkflow,
  live,
}: UseWorkflowGraphEditorInput) {
  const { screenToFlowPosition, fitView } = useReactFlow();
  const storedDrillPath = useWorkflowDrillStore((state) =>
    workflowId === undefined
      ? EMPTY_WORKFLOW_DRILL_PATH
      : (state.byWorkflow[workflowId] ?? EMPTY_WORKFLOW_DRILL_PATH),
  );
  const [localDrillPath, setLocalDrillPath] = useState<WorkflowDrillStep[]>([]);
  const drillPath = workflowId === undefined ? localDrillPath : storedDrillPath;
  const setDrillPath = (
    next:
      | readonly WorkflowDrillStep[]
      | ((current: readonly WorkflowDrillStep[]) => readonly WorkflowDrillStep[]),
  ) => {
    const resolved = typeof next === 'function' ? next(drillPath) : next;
    if (workflowId === undefined) {
      setLocalDrillPath([...resolved]);
      return;
    }
    useWorkflowDrillStore.getState().setDrillPath(workflowId, resolved);
  };
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [mode, setModeState] = useState<'canvas' | 'json'>('canvas');
  const [rankdir, setRankdir] = useState<WorkflowRankdir>('LR');
  const [dragPositions, setDragPositions] = useState<Record<string, WorkflowPoint>>({});
  // biome-ignore lint/correctness/useExhaustiveDependencies: drill setter is derived from the workflow store key
  useEffect(() => {
    if (workflowGraphAtPath(spec, drillPath) === null) {
      setDrillPath([]);
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
    }
  }, [drillPath, spec]);
  const drillKey = drillPathKey(drillPath);
  const currentGraph = workflowGraphAtPath(spec, drillPath) ?? spec.graph;
  const currentIssues = scopeWorkflowIssuesToGraph(spec, issues, drillPath, currentGraph);
  const { preview, toggleInlinePath, expandAllInline, collapseAllInline } =
    useWorkflowInlinePreview(drillKey);
  const liveView = useWorkflowEditorLiveView({
    spec,
    drillPath,
    ...(live === undefined ? {} : { live }),
  });
  const canvas = buildWorkflowInlineCanvas({
    graph: currentGraph,
    rankdir,
    positions: dragPositions,
    useSavedPositions: true,
    ...(subflowCatalog === undefined ? {} : { catalog: subflowCatalog }),
    ...(workflowId === undefined ? {} : { rootWorkflowId: workflowId }),
    collapsed: preview.collapsed,
    expanded: preview.expanded,
    expandByDefault: preview.expandAll,
    issues: currentIssues,
    selectedNodeId,
    overlays: liveView.overlays,
    edgeOverlays: liveView.edgeOverlays,
  });
  const {
    nodes,
    edges,
    selectedRootNode,
    selectedRootEdge,
    inlineNodeSelection,
    inlineEdgeSelection,
    focusGroup,
  } = resolveWorkflowEditorCanvasState({
    graph: currentGraph,
    canvas,
    selectedNodeId,
    selectedEdgeId,
    activeNodeId: liveView.activeNode?.nodeId ?? null,
  });
  const crumbs = drillBreadcrumbs(spec.graph, drillPath, spec.meta.name || 'Workflow');
  const clearSelection = () => {
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
  };
  const setMode = (next: 'canvas' | 'json') => {
    if (next === mode) {
      return;
    }
    setModeState(next);
    clearSelection();
  };
  const selectNode = (nodeId: string | null) => {
    setSelectedNodeId(nodeId);
    setSelectedEdgeId(null);
  };
  const selectEdge = (edgeId: string | null) => {
    setSelectedEdgeId(edgeId);
    setSelectedNodeId(null);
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
    setModeState('canvas');
    setDrillPath((current) => [...current, step]);
    clearSelection();
  };
  const drillTo = (path: readonly WorkflowDrillStep[]) => {
    setModeState('canvas');
    setDrillPath(path);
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
    const result = createWorkflowNodeForAdd(type, currentGraph, { agents, workflowOptions });
    if (!result.ok) {
      toast.add({ title: 'Cannot add node', description: result.error, type: 'error' });
      return;
    }
    const fallback: WorkflowPoint = {
      x: 120 + currentGraph.nodes.length * 28,
      y: 100 + currentGraph.nodes.length * 22,
    };
    onChange(addWorkflowNode(spec, drillPath, result.node, position ?? fallback));
    selectNode(result.node.id);
  };
  const focusIssue = (issue: WorkflowCanvasIssueInput) => {
    const location = resolveWorkflowValidationIssueLocation(spec, issue);
    setModeState('canvas');
    if (location !== null) {
      setDrillPath(location.drillPath);
      selectNode(location.nodeId ?? null);
    }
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
    currentIssues,
    nodes,
    edges,
    canvas,
    selectedRootNode,
    selectedRootEdge,
    inlineNodeSelection,
    inlineEdgeSelection,
    crumbs,
    drillTargets: selectedRootNode === null ? [] : drillTargetsForNode(selectedRootNode),
    variables: availableWorkflowVariables(spec, drillPath),
    focusGroup,
    liveActiveNode: liveView.activeNode,
    liveActiveNodeLabel: liveView.activeNodeLabel,
    clearSelection,
    selectNode,
    selectEdge,
    workflowId,
    subflowCatalog,
    toggleInlinePath,
    expandAllInline,
    collapseAllInline,
    drillInto,
    drillTo,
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
    focusIssue,
  };
}
