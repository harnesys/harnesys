import type { WorkflowGraph, WorkflowNode } from '@harnesys/contracts';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { useMemo } from 'react';
import {
  buildWorkflowCanvas,
  isWorkflowBodyContainer,
  layoutWorkflowGraph,
  type WorkflowCanvasEdgeOverlay,
  type WorkflowNodeOverlay,
  workflowNodeLabel,
} from '@/features/workflows/common';
import type { RunActiveNode } from '../model/run-active-node';
import { moveRovingNodeId, type RunRovingKey } from '../model/run-drill';
import { RunGraphCanvas } from './run-graph-canvas';
import { RunGraphNodeList } from './run-graph-node-list';

export const RUN_GRAPH_DIRECT_NODE_LIMIT = 150;

const ROVING_KEYS: ReadonlySet<string> = new Set([
  'ArrowDown',
  'ArrowUp',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
]);

export interface RunGraphViewProps {
  graph: WorkflowGraph;
  scopeKey: string;
  overlays: Readonly<Record<string, WorkflowNodeOverlay>>;
  edgeOverlays: Readonly<Record<string, WorkflowCanvasEdgeOverlay>>;
  selectedNodeId: string | null;
  activeNode: RunActiveNode | null;
  activeNodeLabel: string | null;
  onSelectNode: (nodeId: string | null) => void;
  onOpenNode: (nodeId: string) => void;
  onDrillNode: (nodeId: string) => void;
  onExitDrill: () => void;
  canExitDrill: boolean;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return target.closest('input, textarea, select, button, a, [contenteditable="true"]') !== null;
}

function isDrillable(node: WorkflowNode): boolean {
  return isWorkflowBodyContainer(node);
}

function RunGraphDirectCanvas({
  graph,
  overlays,
  edgeOverlays,
  selectedNodeId,
  activeNode,
  activeNodeLabel,
  onSelectNode,
  onOpenNode,
}: {
  graph: WorkflowGraph;
  overlays: Readonly<Record<string, WorkflowNodeOverlay>>;
  edgeOverlays: Readonly<Record<string, WorkflowCanvasEdgeOverlay>>;
  selectedNodeId: string | null;
  activeNode: RunActiveNode | null;
  activeNodeLabel: string | null;
  onSelectNode: (nodeId: string | null) => void;
  onOpenNode: (nodeId: string) => void;
}) {
  const layout = useMemo(() => layoutWorkflowGraph(graph, { useSavedPositions: true }), [graph]);
  const canvas = useMemo(
    () =>
      buildWorkflowCanvas({
        graph,
        rankdir: layout.rankdir,
        positions: layout.positions,
        overlays,
        edgeOverlays,
      }),
    [graph, layout, overlays, edgeOverlays],
  );
  const activeNodeId = activeNode?.nodeId ?? null;
  const flowNodes = useMemo(
    () =>
      canvas.nodes.map((node) => ({
        ...node,
        selected: node.id === selectedNodeId,
        data: {
          ...node.data,
          active: activeNodeId !== null && node.id === activeNodeId,
        },
      })),
    [canvas.nodes, selectedNodeId, activeNodeId],
  );
  return (
    <RunGraphCanvas
      nodes={flowNodes}
      edges={canvas.edges}
      activeNode={activeNode}
      activeNodeLabel={activeNodeLabel}
      onNodeClick={(nodeId) => onSelectNode(nodeId)}
      onNodeDoubleClick={(node) => onOpenNode(node.id)}
      onPaneClick={() => onSelectNode(null)}
    />
  );
}

export function RunGraphView({
  graph,
  scopeKey,
  overlays,
  edgeOverlays,
  selectedNodeId,
  activeNode,
  activeNodeLabel,
  onSelectNode,
  onOpenNode,
  onDrillNode,
  onExitDrill,
  canExitDrill,
}: RunGraphViewProps) {
  const nodeIds = graph.nodes.map((node) => node.id);
  const selectedNode = graph.nodes.find((node) => node.id === selectedNodeId) ?? null;
  const directRender = graph.nodes.length <= RUN_GRAPH_DIRECT_NODE_LIMIT;

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (isEditableTarget(event.target)) {
      return;
    }
    if (event.key === 'Escape') {
      if (canExitDrill) {
        event.preventDefault();
        onExitDrill();
      }
      return;
    }
    if (event.key === 'Enter') {
      if (selectedNode !== null && (isDrillable(selectedNode) || selectedNode.type === 'subflow')) {
        event.preventDefault();
        onOpenNode(selectedNode.id);
      }
      return;
    }
    if (!ROVING_KEYS.has(event.key)) {
      return;
    }
    event.preventDefault();
    const next = moveRovingNodeId(selectedNodeId, event.key as RunRovingKey, nodeIds);
    if (next !== null) {
      onSelectNode(next);
    }
  };

  let content: ReactNode;
  if (directRender) {
    content = (
      <RunGraphDirectCanvas
        key={scopeKey}
        graph={graph}
        overlays={overlays}
        edgeOverlays={edgeOverlays}
        selectedNodeId={selectedNodeId}
        activeNode={activeNode}
        activeNodeLabel={activeNodeLabel}
        onSelectNode={onSelectNode}
        onOpenNode={onOpenNode}
      />
    );
  } else {
    content = (
      <RunGraphNodeList
        graph={graph}
        overlays={overlays}
        selectedNodeId={selectedNodeId}
        onSelect={(nodeId) => onSelectNode(nodeId)}
        onOpenNode={(nodeId) => onOpenNode(nodeId)}
        onDrill={(nodeId) => {
          const node = graph.nodes.find((entry) => entry.id === nodeId);
          if (node !== undefined && isDrillable(node)) {
            onDrillNode(nodeId);
          }
        }}
      />
    );
  }

  return (
    <div
      className="relative flex min-h-0 min-w-0 flex-1 flex-col outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-inset"
      tabIndex={0}
      role="tree"
      aria-label="Workflow run graph"
      data-testid="run-graph-keyboard"
      data-focused-node={selectedNodeId ?? ''}
      onKeyDown={handleKeyDown}
    >
      {content}
      <p className="sr-only" aria-live="polite" data-testid="run-graph-live">
        {selectedNode === null
          ? 'No node selected'
          : `Focused node ${workflowNodeLabel(selectedNode)} (${selectedNode.type})`}
      </p>
    </div>
  );
}
