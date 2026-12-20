import type { WorkflowGraph, WorkflowGraphLayout, WorkflowNode } from '@harnesys/contracts';
import dagre from 'dagre';
import { graphAtDrillPath, isWorkflowContainer } from './graph-drill';
import type { WorkflowDrillStep, WorkflowPoint, WorkflowRankdir } from './graph-types';
import { workflowNodeHandles } from './node-handles';

export const WORKFLOW_NODE_WIDTH = 240;
export const WORKFLOW_NODE_CONTAINER_WIDTH = 268;
export const WORKFLOW_NODE_HEADER_HEIGHT = 44;
export const WORKFLOW_NODE_PORT_HEIGHT = 22;
export const WORKFLOW_NODE_PADDING = 10;
export const WORKFLOW_NODE_SUMMARY_HEIGHT = 22;
export const WORKFLOW_NODE_MIN_HEIGHT = 56;

export interface WorkflowNodeSize {
  width: number;
  height: number;
}

export interface WorkflowLayoutSpacing {
  nodesep?: number;
  ranksep?: number;
  marginx?: number;
  marginy?: number;
}

export interface WorkflowLayoutOptions {
  rankdir?: WorkflowRankdir;
  spacing?: WorkflowLayoutSpacing;
  /** Overlay `graph.layout.nodes` on top of the dagre result. Defaults to true. */
  useSavedPositions?: boolean;
  nodeSize?: (node: WorkflowNode) => WorkflowNodeSize;
}

export interface WorkflowLayoutResult {
  rankdir: WorkflowRankdir;
  positions: Record<string, WorkflowPoint>;
  /** Node ids whose position came from the persisted `graph.layout`. */
  savedNodeIds: string[];
}

export function estimateWorkflowNodeSize(node: WorkflowNode): WorkflowNodeSize {
  const handles = workflowNodeHandles(node).length;
  const container = isWorkflowContainer(node);
  const extra = container ? WORKFLOW_NODE_SUMMARY_HEIGHT : 0;
  const progress = node.type === 'foreach' ? WORKFLOW_NODE_SUMMARY_HEIGHT : 0;
  const height = Math.max(
    WORKFLOW_NODE_MIN_HEIGHT,
    WORKFLOW_NODE_HEADER_HEIGHT +
      WORKFLOW_NODE_PADDING +
      handles * WORKFLOW_NODE_PORT_HEIGHT +
      extra +
      progress,
  );
  return {
    width: container ? WORKFLOW_NODE_CONTAINER_WIDTH : WORKFLOW_NODE_WIDTH,
    height,
  };
}

function dagrePositions(
  graph: WorkflowGraph,
  rankdir: WorkflowRankdir,
  spacing: Required<WorkflowLayoutSpacing>,
  sizeOf: (node: WorkflowNode) => WorkflowNodeSize,
): Record<string, WorkflowPoint> {
  if (graph.nodes.length === 0) {
    return {};
  }
  const layoutGraph = new dagre.graphlib.Graph();
  layoutGraph.setDefaultEdgeLabel(() => ({}));
  layoutGraph.setGraph({
    rankdir,
    nodesep: spacing.nodesep,
    ranksep: spacing.ranksep,
    marginx: spacing.marginx,
    marginy: spacing.marginy,
  });
  const ids = new Set<string>();
  for (const node of graph.nodes) {
    const size = sizeOf(node);
    layoutGraph.setNode(node.id, { width: size.width, height: size.height });
    ids.add(node.id);
  }
  const seen = new Set<string>();
  for (const edge of graph.edges) {
    if (!ids.has(edge.from) || !ids.has(edge.to) || edge.from === edge.to) {
      continue;
    }
    const key = `${edge.from}->${edge.to}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    layoutGraph.setEdge(edge.from, edge.to);
  }
  dagre.layout(layoutGraph);
  const positions: Record<string, WorkflowPoint> = {};
  for (const node of graph.nodes) {
    const placed = layoutGraph.node(node.id);
    const size = sizeOf(node);
    positions[node.id] = {
      x: placed.x - size.width / 2,
      y: placed.y - size.height / 2,
    };
  }
  return positions;
}

export function layoutWorkflowGraph(
  graph: WorkflowGraph,
  options: WorkflowLayoutOptions = {},
): WorkflowLayoutResult {
  const rankdir = options.rankdir ?? 'LR';
  const spacing: Required<WorkflowLayoutSpacing> = {
    nodesep: options.spacing?.nodesep ?? 64,
    ranksep: options.spacing?.ranksep ?? 96,
    marginx: options.spacing?.marginx ?? 40,
    marginy: options.spacing?.marginy ?? 40,
  };
  const sizeOf = options.nodeSize ?? estimateWorkflowNodeSize;
  const positions = dagrePositions(graph, rankdir, spacing, sizeOf);
  const savedNodeIds: string[] = [];
  if (options.useSavedPositions !== false && graph.layout !== undefined) {
    for (const node of graph.nodes) {
      const saved = graph.layout.nodes[node.id];
      if (saved !== undefined && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
        positions[node.id] = { x: saved.x, y: saved.y };
        savedNodeIds.push(node.id);
      }
    }
  }
  return { rankdir, positions, savedNodeIds };
}

export function layoutWorkflowGraphAtPath(
  root: WorkflowGraph,
  path: readonly WorkflowDrillStep[],
  options: WorkflowLayoutOptions = {},
): { graph: WorkflowGraph; layout: WorkflowLayoutResult } | null {
  const graph = graphAtDrillPath(root, path);
  if (graph === null) {
    return null;
  }
  return { graph, layout: layoutWorkflowGraph(graph, options) };
}

export function toWorkflowGraphLayout(
  positions: Readonly<Record<string, WorkflowPoint>>,
): WorkflowGraphLayout {
  const nodes: Record<string, WorkflowPoint> = {};
  for (const [id, position] of Object.entries(positions)) {
    if (Number.isFinite(position.x) && Number.isFinite(position.y)) {
      nodes[id] = { x: position.x, y: position.y };
    }
  }
  return { nodes };
}
