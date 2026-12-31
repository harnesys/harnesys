import type {
  WorkflowGraph,
  WorkflowNode,
  WorkflowNodeId,
  WorkflowStepStatus,
} from '@harnesys/contracts';
import {
  isWorkflowBodyContainer,
  isWorkflowContainer,
  workflowContainerChildCount,
  workflowNodeLabel,
} from './graph-drill';
import type {
  WorkflowCanvasEdge,
  WorkflowCanvasNode,
  WorkflowDrillStep,
  WorkflowEdgeData,
  WorkflowEdgeTone,
  WorkflowNodeData,
  WorkflowNodeIssue,
  WorkflowNodeIssueSeverity,
  WorkflowNodeOverlay,
  WorkflowPoint,
  WorkflowRankdir,
} from './graph-types';
import { workflowEdgeLabel, workflowHandleTone } from './node-handles';

export interface WorkflowCanvasIssueInput {
  nodeId?: WorkflowNodeId;
  path?: readonly (string | number)[];
  drillPath?: readonly WorkflowDrillStep[];
  message: string;
  severity?: WorkflowNodeIssueSeverity;
}

export interface WorkflowCanvasEdgeOverlay {
  active?: boolean;
  status?: WorkflowStepStatus;
  locked?: boolean;
}

export interface WorkflowCanvasNodesInput {
  graph: WorkflowGraph;
  rankdir?: WorkflowRankdir;
  positions?: Readonly<Record<string, WorkflowPoint>>;
  overlays?: Readonly<Record<string, WorkflowNodeOverlay>>;
  issues?: readonly WorkflowCanvasIssueInput[];
  drillPath?: readonly WorkflowDrillStep[];
}

export interface WorkflowCanvasEdgesInput {
  graph: WorkflowGraph;
  overlays?: Readonly<Record<string, WorkflowNodeOverlay>>;
  edgeOverlays?: Readonly<Record<string, WorkflowCanvasEdgeOverlay>>;
}

export interface WorkflowCanvasInput extends WorkflowCanvasNodesInput {
  edgeOverlays?: Readonly<Record<string, WorkflowCanvasEdgeOverlay>>;
}

function issuesByNode(
  issues: readonly WorkflowCanvasIssueInput[] | undefined,
): Map<string, WorkflowNodeIssue[]> {
  const map = new Map<string, WorkflowNodeIssue[]>();
  for (const issue of issues ?? []) {
    if (issue.nodeId === undefined) {
      continue;
    }
    const list = map.get(issue.nodeId);
    const entry: WorkflowNodeIssue = {
      message: issue.message,
      severity: issue.severity ?? 'error',
    };
    if (list === undefined) {
      map.set(issue.nodeId, [entry]);
    } else {
      list.push(entry);
    }
  }
  return map;
}

function nodePosition(
  graph: WorkflowGraph,
  input: WorkflowCanvasNodesInput,
  nodeId: string,
): WorkflowPoint {
  const explicit = input.positions?.[nodeId];
  if (explicit !== undefined) {
    return { x: explicit.x, y: explicit.y };
  }
  const saved = graph.layout?.nodes[nodeId];
  if (saved !== undefined) {
    return { x: saved.x, y: saved.y };
  }
  return { x: 0, y: 0 };
}

function nodeData(
  node: WorkflowNode,
  input: WorkflowCanvasNodesInput,
  issueMap: ReadonlyMap<string, WorkflowNodeIssue[]>,
): WorkflowNodeData {
  const data: WorkflowNodeData = {
    node,
    drillable: isWorkflowBodyContainer(node),
  };
  if (input.rankdir !== undefined) {
    data.rankdir = input.rankdir;
  }
  const overlay = input.overlays?.[node.id];
  if (overlay !== undefined) {
    data.overlay = overlay;
  }
  const issues = issueMap.get(node.id);
  if (issues !== undefined && issues.length > 0) {
    data.issues = issues;
  }
  if (isWorkflowContainer(node)) {
    data.childCount = workflowContainerChildCount(node);
  }
  return data;
}

export function buildWorkflowCanvasNodes(input: WorkflowCanvasNodesInput): WorkflowCanvasNode[] {
  const issueMap = issuesByNode(input.issues);
  return input.graph.nodes.map((node) => ({
    id: node.id,
    type: 'workflow-node',
    position: nodePosition(input.graph, input, node.id),
    data: nodeData(node, input, issueMap),
  }));
}

function derivedEdgeStatus(
  tone: WorkflowEdgeTone,
  status: WorkflowStepStatus | undefined,
): WorkflowStepStatus | undefined {
  if (status === 'running') {
    return 'running';
  }
  if (status === 'ok' && tone !== 'error') {
    return 'ok';
  }
  if (status === 'failed' && tone === 'error') {
    return 'failed';
  }
  return undefined;
}

export function buildWorkflowCanvasEdges(input: WorkflowCanvasEdgesInput): WorkflowCanvasEdge[] {
  const byId = new Map(input.graph.nodes.map((node) => [node.id, node] as const));
  const edges: WorkflowCanvasEdge[] = [];
  for (const edge of input.graph.edges) {
    const source = byId.get(edge.from);
    const target = byId.get(edge.to);
    if (source === undefined || target === undefined) {
      continue;
    }
    const tone = workflowHandleTone(source, edge.fromHandle);
    const overlay = input.edgeOverlays?.[edge.id];
    const sourceOverlay = input.overlays?.[edge.from];
    const active = overlay?.active ?? sourceOverlay?.status === 'running';
    const status = overlay?.status ?? derivedEdgeStatus(tone, sourceOverlay?.status);
    const locked = overlay?.locked ?? sourceOverlay?.locked;
    const data: WorkflowEdgeData = {
      label: workflowEdgeLabel(edge, source),
      handle: edge.fromHandle,
      tone,
      active,
      ...(status !== undefined ? { status } : {}),
      ...(locked !== undefined ? { locked } : {}),
    };
    edges.push({
      id: edge.id,
      source: edge.from,
      target: edge.to,
      sourceHandle: edge.fromHandle,
      type: 'workflow-edge',
      data,
    });
  }
  return edges;
}

export function buildWorkflowCanvas(input: WorkflowCanvasInput): {
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
} {
  return {
    nodes: buildWorkflowCanvasNodes(input),
    edges: buildWorkflowCanvasEdges({
      graph: input.graph,
      overlays: input.overlays,
      edgeOverlays: input.edgeOverlays,
    }),
  };
}

/** Accessible label for a canvas node (used by a11y/tests and inspector). */
export function workflowCanvasNodeLabel(node: WorkflowNode): string {
  return workflowNodeLabel(node);
}
