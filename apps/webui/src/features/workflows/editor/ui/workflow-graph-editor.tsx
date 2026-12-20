import type { WorkflowNodeType, WorkflowSpec } from '@harnesys/contracts';
import {
  type Connection,
  type EdgeChange,
  type NodeChange,
  ReactFlowProvider,
  useReactFlow,
} from '@xyflow/react';
import { type DragEvent as ReactDragEvent, useEffect, useState } from 'react';
import {
  buildWorkflowCanvas,
  drillBreadcrumbs,
  drillPathKey,
  drillTargetsForNode,
  layoutWorkflowGraph,
  type WorkflowCanvasEdge,
  type WorkflowCanvasIssueInput,
  type WorkflowCanvasNode,
  type WorkflowDrillStep,
  WorkflowFlowCanvas,
  type WorkflowPoint,
  type WorkflowRankdir,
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
import type { WorkflowAgentOption, WorkflowOption } from '../model/workflow-editor-types';
import { WORKFLOW_GRAPH_DND_TYPE, WorkflowGraphPalette } from './workflow-graph-palette';
import { WorkflowGraphSidePanel } from './workflow-graph-side-panel';
import { WorkflowGraphToolbar } from './workflow-graph-toolbar';
import { WorkflowJsonTab } from './workflow-json-tab';

export interface WorkflowGraphEditorProps {
  orgId: string;
  spec: WorkflowSpec;
  onChange: (spec: WorkflowSpec) => void;
  issues: readonly WorkflowCanvasIssueInput[];
  agents: readonly WorkflowAgentOption[];
  workflowOptions: readonly WorkflowOption[];
  readOnly?: boolean;
}

export function WorkflowGraphEditor(props: WorkflowGraphEditorProps) {
  return (
    <ReactFlowProvider>
      <WorkflowGraphEditorInner {...props} />
    </ReactFlowProvider>
  );
}

function isWorkflowNodeType(value: string): value is WorkflowNodeType {
  return WORKFLOW_NODE_CATALOG.some((entry) => entry.type === value);
}

function WorkflowGraphEditorInner({
  spec,
  onChange,
  issues,
  agents,
  workflowOptions,
  readOnly = false,
}: WorkflowGraphEditorProps) {
  const { screenToFlowPosition } = useReactFlow();
  const [drillPath, setDrillPath] = useState<WorkflowDrillStep[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [mode, setMode] = useState<'canvas' | 'json'>('canvas');
  const [rankdir, setRankdir] = useState<WorkflowRankdir>('LR');
  const [dragPositions, setDragPositions] = useState<Record<string, WorkflowPoint>>({});
  useEffect(() => {
    if (workflowGraphAtPath(spec, drillPath) === null) {
      setDrillPath([]);
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
    }
  }, [drillPath, spec]);
  const currentGraph = workflowGraphAtPath(spec, drillPath) ?? spec.graph;
  const layout = layoutWorkflowGraph(currentGraph, { rankdir, useSavedPositions: true });
  const positions: Record<string, WorkflowPoint> = { ...layout.positions, ...dragPositions };
  const currentIssues = issues.filter(
    (issue) =>
      issue.nodeId !== undefined && currentGraph.nodes.some((node) => node.id === issue.nodeId),
  );
  const canvas = buildWorkflowCanvas({
    graph: currentGraph,
    rankdir,
    positions,
    issues: currentIssues,
    drillPath,
  });
  const nodes: WorkflowCanvasNode[] = canvas.nodes.map((node) => ({
    ...node,
    selected: node.id === selectedNodeId,
  }));
  const edges: WorkflowCanvasEdge[] = canvas.edges.map((edge) => ({
    ...edge,
    selected: edge.id === selectedEdgeId,
  }));
  const selectedNode = currentGraph.nodes.find((node) => node.id === selectedNodeId) ?? null;
  const selectedEdge = currentGraph.edges.find((edge) => edge.id === selectedEdgeId) ?? null;
  const crumbs = drillBreadcrumbs(spec.graph, drillPath, spec.meta.name || 'Workflow');
  const drillTargets = selectedNode === null ? [] : drillTargetsForNode(selectedNode);
  const variables = availableWorkflowVariables(spec, drillPath);

  const clearSelection = () => {
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
  };
  const drillInto = (step: WorkflowDrillStep) => {
    setDrillPath((current) => [...current, step]);
    clearSelection();
  };
  const handleNodesChange = (changes: NodeChange<WorkflowCanvasNode>[]) => {
    for (const change of changes) {
      if (change.type === 'position' && change.position !== undefined) {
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
        onChange(removeWorkflowNode(spec, drillPath, change.id));
        if (selectedNodeId === change.id) {
          setSelectedNodeId(null);
        }
      }
    }
  };
  const handleEdgesChange = (changes: EdgeChange<WorkflowCanvasEdge>[]) => {
    for (const change of changes) {
      if (change.type === 'remove') {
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
    setSelectedNodeId(id);
    setSelectedEdgeId(null);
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
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="workflow-graph-editor">
      <WorkflowGraphToolbar
        crumbs={crumbs}
        onNavigate={(path) => {
          setDrillPath([...path]);
          clearSelection();
        }}
        mode={mode}
        onModeChange={setMode}
        rankdir={rankdir}
        onRankdirChange={setRankdir}
        onAutoLayout={() => {
          onChange(autoArrangeWorkflowAtPath(spec, drillPath, rankdir));
          setDragPositions({});
        }}
        readOnly={readOnly}
      />
      {mode === 'json' ? (
        <WorkflowJsonTab
          spec={spec}
          onChange={(next) => {
            onChange(next);
            clearSelection();
          }}
        />
      ) : (
        <div className="flex min-h-0 flex-1">
          <div
            className="relative min-h-0 min-w-0 flex-1"
            onDragOver={(event) => {
              if (event.dataTransfer.types.includes(WORKFLOW_GRAPH_DND_TYPE)) {
                event.preventDefault();
                event.dataTransfer.dropEffect = 'copy';
              }
            }}
            onDrop={handleDrop}
          >
            {readOnly ? null : <WorkflowGraphPalette onAdd={(type) => addNode(type)} />}
            <WorkflowFlowCanvas
              key={`${drillPathKey(drillPath)}:${rankdir}`}
              nodes={nodes}
              edges={edges}
              readOnly={readOnly}
              onNodesChange={readOnly ? undefined : handleNodesChange}
              onEdgesChange={readOnly ? undefined : handleEdgesChange}
              onConnect={readOnly ? undefined : handleConnect}
              onNodeClick={(node) => {
                setSelectedNodeId(node.id);
                setSelectedEdgeId(null);
              }}
              onNodeDoubleClick={(node) => {
                const nodeSource = currentGraph.nodes.find((entry) => entry.id === node.id);
                if (nodeSource === undefined) {
                  return;
                }
                const targets = drillTargetsForNode(nodeSource);
                if (targets.length === 1 && targets[0] !== undefined) {
                  drillInto(targets[0].step);
                } else {
                  setSelectedNodeId(node.id);
                  setSelectedEdgeId(null);
                }
              }}
              onEdgeClick={(edge) => {
                setSelectedEdgeId(edge.id);
                setSelectedNodeId(null);
              }}
              onPaneClick={clearSelection}
              testId="workflow-graph-canvas"
            />
          </div>
          <WorkflowGraphSidePanel
            spec={spec}
            selectedNode={selectedNode}
            selectedEdge={selectedEdge}
            drillTargets={drillTargets}
            variables={variables}
            agents={agents}
            workflowOptions={workflowOptions}
            issues={issues}
            graphNodes={currentGraph.nodes}
            readOnly={readOnly}
            onDrill={drillInto}
            onNodeChange={(next) => {
              if (selectedNode === null) {
                return;
              }
              onChange(updateWorkflowNode(spec, drillPath, selectedNode.id, () => next));
            }}
            onNodeDelete={() => {
              if (selectedNode === null) {
                return;
              }
              onChange(removeWorkflowNode(spec, drillPath, selectedNode.id));
              setSelectedNodeId(null);
            }}
            onEdgeLabelChange={(label) => {
              if (selectedEdge === null) {
                return;
              }
              onChange(updateWorkflowEdgeLabel(spec, drillPath, selectedEdge.id, label));
            }}
            onEdgeDelete={() => {
              if (selectedEdge === null) {
                return;
              }
              onChange(removeWorkflowEdge(spec, drillPath, selectedEdge.id));
              setSelectedEdgeId(null);
            }}
            onSelectNode={(nodeId) => {
              setSelectedNodeId(nodeId);
              setSelectedEdgeId(null);
            }}
            onClearSelection={clearSelection}
          />
        </div>
      )}
    </div>
  );
}
