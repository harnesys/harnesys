import '@xyflow/react/dist/style.css';
import './workflow-flow.css';
import {
  Background,
  MarkerType,
  type OnConnect,
  type OnEdgesChange,
  type OnMoveStart,
  type OnNodesChange,
  ReactFlow,
  type ReactFlowInstance,
} from '@xyflow/react';
import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';
import type { WorkflowCanvasEdge, WorkflowCanvasNode } from '../model/graph-types';
import {
  type WorkflowCanvasActions,
  WorkflowCanvasActionsProvider,
} from './workflow-canvas-context';
import { WorkflowEdgeView } from './workflow-edge';
import { workflowEdgeStroke } from './workflow-edge-appearance';
import { WorkflowNodeView } from './workflow-node';

const NODE_TYPES = { 'workflow-node': WorkflowNodeView };
const EDGE_TYPES = { 'workflow-edge': WorkflowEdgeView };

export interface WorkflowCanvasSelection {
  nodeIds: string[];
  edgeIds: string[];
}

export interface WorkflowFlowCanvasProps {
  nodes: readonly WorkflowCanvasNode[];
  edges: readonly WorkflowCanvasEdge[];
  readOnly?: boolean;
  fitView?: boolean;
  onNodesChange?: OnNodesChange<WorkflowCanvasNode>;
  onEdgesChange?: OnEdgesChange<WorkflowCanvasEdge>;
  onConnect?: OnConnect;
  onNodeClick?: (node: WorkflowCanvasNode) => void;
  onNodeDoubleClick?: (node: WorkflowCanvasNode) => void;
  onEdgeClick?: (edge: WorkflowCanvasEdge) => void;
  onPaneClick?: () => void;
  onSelectionChange?: (selection: WorkflowCanvasSelection) => void;
  /** Fires when panning/zooming starts; `event === null` for programmatic moves. */
  onMoveStart?: OnMoveStart;
  onInit?: (instance: ReactFlowInstance<WorkflowCanvasNode, WorkflowCanvasEdge>) => void;
  /** Inline subflow actions (expand/collapse, open subflow) used by node views. */
  actions?: WorkflowCanvasActions;
  children?: ReactNode;
  className?: string;
  testId?: string;
  minZoom?: number;
  maxZoom?: number;
}

export function WorkflowFlowCanvas({
  nodes,
  edges,
  readOnly = false,
  fitView = true,
  onNodesChange,
  onEdgesChange,
  onConnect,
  onNodeClick,
  onNodeDoubleClick,
  onEdgeClick,
  onPaneClick,
  onSelectionChange,
  onMoveStart,
  onInit,
  actions,
  children,
  className,
  testId,
  minZoom = 0.2,
  maxZoom = 1.5,
}: WorkflowFlowCanvasProps) {
  const flowNodes = [...nodes];
  const flowEdges: WorkflowCanvasEdge[] = edges.map((edge) => ({
    ...edge,
    markerEnd:
      edge.markerEnd ??
      ({
        type: MarkerType.ArrowClosed,
        width: 14,
        height: 14,
        color: workflowEdgeStroke(edge.data, edge.selected),
      } as const),
  }));
  return (
    <div
      className={cn('workflow-flow relative h-full min-h-0 w-full min-w-0', className)}
      data-testid={testId ?? 'workflow-flow'}
    >
      <WorkflowCanvasActionsProvider actions={actions}>
        <ReactFlow
          className="h-full w-full bg-background"
          nodes={flowNodes}
          edges={flowEdges}
          nodeTypes={NODE_TYPES}
          edgeTypes={EDGE_TYPES}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onNodeClick={onNodeClick ? (_, node) => onNodeClick(node) : undefined}
          onNodeDoubleClick={onNodeDoubleClick ? (_, node) => onNodeDoubleClick(node) : undefined}
          onEdgeClick={onEdgeClick ? (_, edge) => onEdgeClick(edge) : undefined}
          onPaneClick={onPaneClick}
          onMoveStart={onMoveStart}
          onInit={onInit}
          onSelectionChange={
            onSelectionChange
              ? ({ nodes: selectedNodes, edges: selectedEdges }) =>
                  onSelectionChange({
                    nodeIds: selectedNodes.map((node) => node.id),
                    edgeIds: selectedEdges.map((edge) => edge.id),
                  })
              : undefined
          }
          nodesDraggable={!readOnly}
          nodesConnectable={!readOnly}
          edgesReconnectable={!readOnly}
          elementsSelectable
          deleteKeyCode={readOnly ? null : ['Backspace', 'Delete']}
          fitView={fitView}
          fitViewOptions={{ padding: 0.2 }}
          minZoom={minZoom}
          maxZoom={maxZoom}
          proOptions={{ hideAttribution: true }}
        >
          <Background gap={16} size={1} />
          {children}
        </ReactFlow>
      </WorkflowCanvasActionsProvider>
    </div>
  );
}
