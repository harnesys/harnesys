import '@xyflow/react/dist/style.css';
import './board-issue-graph.css';
import type { BoardStatus } from '@harnesys/studio-shared';
import {
  applyNodeChanges,
  Background,
  Controls,
  type Edge,
  MarkerType,
  type NodeChange,
  ReactFlow,
} from '@xyflow/react';
import { useEffect, useState } from 'react';
import { layoutGraph } from '@/features/manage-agent/model/agent-graph-layout';
import { statusOf } from '../model/board-columns';
import type { IssueGraph } from '../model/issue-graph';
import { issueReason } from '../model/issue-reasons';
import {
  type BoardIssueGraphFlowNode,
  BoardIssueGraphNode,
  type BoardIssueGraphNodeData,
} from './board-issue-graph-node';

const NODE_TYPES = { 'board-issue-node': BoardIssueGraphNode };
const NODE_WIDTH = 240;
const NODE_HEIGHT = 128;
const GRID_GAP_X = 32;
const GRID_GAP_Y = 20;
const GRID_COLUMNS = 4;

function gridPositions(
  graph: IssueGraph,
  statuses: BoardStatus[],
): Record<string, { x: number; y: number }> {
  const rowOf = new Map<string, number>();
  const rows = statuses.map((status) => status.key);
  for (const node of graph.nodes) {
    if (!rowOf.has(node.issue.statusKey)) {
      rowOf.set(node.issue.statusKey, rows.indexOf(node.issue.statusKey));
    }
  }
  const usedPerRow = new Map<number, number>();
  const positions: Record<string, { x: number; y: number }> = {};
  for (const node of graph.nodes) {
    const row = rowOf.get(node.issue.statusKey) ?? rows.length;
    const used = usedPerRow.get(row) ?? 0;
    usedPerRow.set(row, used + 1);
    positions[node.issue.id] = {
      x: (used % GRID_COLUMNS) * (NODE_WIDTH + GRID_GAP_X),
      y:
        row * (NODE_HEIGHT + GRID_GAP_Y) +
        Math.floor(used / GRID_COLUMNS) * (NODE_HEIGHT + GRID_GAP_Y),
    };
  }
  return positions;
}

function buildFlowNodes(graph: IssueGraph, statuses: BoardStatus[]): BoardIssueGraphFlowNode[] {
  const positions =
    graph.edges.length === 0
      ? gridPositions(graph, statuses)
      : layoutGraph(
          graph.nodes.map((node) => ({ id: node.issue.id })),
          graph.edges,
          'LR',
          { width: NODE_WIDTH, height: NODE_HEIGHT },
        );
  return graph.nodes.map((node) => {
    const status = statusOf(statuses, node.issue.statusKey);
    const data: BoardIssueGraphNodeData = {
      issue: node.issue,
      statusLabel: status?.label ?? node.issue.statusKey,
      statusColor: status?.color ?? '#94a3b8',
      isBlocked: node.isBlocked,
      blockedBy: node.blockedBy,
    };
    return {
      id: node.issue.id,
      type: 'board-issue-node',
      position: positions[node.issue.id] ?? { x: 0, y: 0 },
      data,
    };
  });
}

function nodeSignature(node: BoardIssueGraphFlowNode): string {
  const issue = node.data.issue;
  return [
    issue.id,
    issue.title,
    issue.statusKey,
    issue.assignee?.displayName ?? '',
    issueReason(issue)?.code ?? '',
    node.data.isBlocked ? '1' : '0',
    node.data.blockedBy.join(','),
  ].join('|');
}

function mergeFlowNodes(
  current: BoardIssueGraphFlowNode[],
  next: BoardIssueGraphFlowNode[],
): BoardIssueGraphFlowNode[] {
  const unchanged =
    current.length === next.length &&
    current.every((node, index) => nodeSignature(node) === nodeSignature(next[index]));
  if (unchanged) {
    return current;
  }
  const positions = new Map(current.map((node) => [node.id, node.position] as const));
  return next.map((node) => ({ ...node, position: positions.get(node.id) ?? node.position }));
}

function flowEdges(graph: IssueGraph): Edge[] {
  return graph.edges.map((edge) => {
    const base = {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      className: `issue-edge-${edge.type}`,
    };
    if (edge.type !== 'blocks') {
      return base;
    }
    return {
      ...base,
      markerEnd: {
        type: MarkerType.ArrowClosed,
        width: 14,
        height: 14,
        color: 'var(--muted-foreground)',
      },
    };
  });
}

export function BoardIssueGraph({
  graph,
  statuses,
  onCardOpen,
}: {
  graph: IssueGraph;
  statuses: BoardStatus[];
  onCardOpen: (issueId: string) => void;
}) {
  const [nodes, setNodes] = useState<BoardIssueGraphFlowNode[]>(() =>
    buildFlowNodes(graph, statuses),
  );
  useEffect(() => {
    setNodes((current) => mergeFlowNodes(current, buildFlowNodes(graph, statuses)));
  }, [graph, statuses]);
  if (graph.nodes.length === 0) {
    return (
      <div
        className="flex flex-1 items-center justify-center p-6 text-center text-muted-foreground text-sm"
        data-testid="board-issue-graph-empty"
      >
        This board has no cards yet. Cards and their blockers, dependents and relations appear here
        once the board has work on it.
      </div>
    );
  }
  const handleNodesChange = (changes: NodeChange<BoardIssueGraphFlowNode>[]) => {
    setNodes((current) => applyNodeChanges(changes, current));
  };
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-testid="board-issue-graph">
      <div className="relative min-h-0 flex-1">
        <ReactFlow
          className="board-issue-graph h-full w-full bg-background"
          nodes={nodes}
          edges={flowEdges(graph)}
          nodeTypes={NODE_TYPES}
          onNodesChange={handleNodesChange}
          onNodeClick={(_, node) => onCardOpen(node.id)}
          nodesConnectable={false}
          edgesFocusable={false}
          deleteKeyCode={null}
          fitView
          fitViewOptions={{ padding: 0.2 }}
          minZoom={0.2}
          maxZoom={1.5}
          proOptions={{ hideAttribution: true }}
        >
          <Background gap={16} size={1} />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
      <footer
        className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t px-4 py-2 text-muted-foreground text-xs"
        data-testid="board-issue-graph-legend"
      >
        <span>
          Solid arrow: blocks · dashed: relates · dotted: duplicate · finished cards without links
          are hidden · click a card for its reason, next step and route
        </span>
        <span className="ml-auto flex shrink-0 gap-2 font-mono text-[10px] text-muted-foreground/70">
          <span>{graph.counts.cards} cards</span>
          <span>{graph.counts.blocked} blocked</span>
          <span>{graph.counts.links} links</span>
        </span>
      </footer>
    </div>
  );
}
