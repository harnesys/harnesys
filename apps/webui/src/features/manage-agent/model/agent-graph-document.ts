import type { Edge as FlowEdge, Node as FlowNode } from '@xyflow/react';
import type { AgentModelRef, Edge, Expr, Node } from 'harnesys';
import { edgeLabelKeys } from './agent-graph-edge-labels';
import { layoutGraph } from './agent-graph-layout';
export type GraphRankdir = 'TB' | 'LR';
export interface GraphNodePosition {
  x: number;
  y: number;
}
export interface StudioGraphLayout {
  rankdir: GraphRankdir;
  positions: Record<string, GraphNodePosition>;
  /** Manually placed edge labels, keyed by edge label key (`from>to#n`). */
  labels?: Record<string, GraphNodePosition>;
}
export interface StudioGraphDocument {
  nodes: Record<string, Node>;
  edges: Edge[];
  layout?: StudioGraphLayout;
  /** Node id of the default (primary) llm:generate node; its model follows the agent default. */
  primary?: string;
  toolPolicy?: 'explicit';
}
export interface HarnesysGraph {
  nodes: Record<string, Node>;
  edges: Edge[];
}
export interface AgentGraphFlowNodeData {
  spec: Node;
  rankdir: GraphRankdir;
  primary?: string;
  issue?: 'error' | 'warning';
  [key: string]: unknown;
}
export type EdgeRoute =
  | { kind: 'back'; side: -1 | 1 }
  | { kind: 'parallel'; index: number; count: number };
export interface AgentGraphFlowEdgeData {
  when?: Expr;
  route?: EdgeRoute;
  labelKey?: string;
  /** Position of the label along the edge polyline, 0 = source, 1 = target. */
  labelAt?: number;
  /** Absolute label position set by dragging the label. */
  label?: GraphNodePosition;
  [key: string]: unknown;
}
export type AgentGraphFlowNode = FlowNode<AgentGraphFlowNodeData, 'agent-graph-node'>;
export type AgentGraphFlowEdge = FlowEdge<AgentGraphFlowEdgeData> & {
  data: AgentGraphFlowEdgeData;
};
const DEFAULT_THINK: Node = {
  type: 'llm:generate',
  prompt: 'main',
  messages: '$state.messages',
};
const DEFAULT_REACT_NODES: Record<string, Node> = {
  start: { type: 'core:start' },
  think: DEFAULT_THINK,
  act: {
    type: 'tool:call',
    calls: '$output.toolCalls',
    concurrency: 'parallel',
  },
  end: { type: 'core:end' },
};
const DEFAULT_REACT_EDGES: Edge[] = [
  { from: 'start', to: 'think' },
  { from: 'think', to: 'act', when: '$output.finishReason = "tool-calls"' },
  { from: 'think', to: 'end', when: '$output.finishReason = "stop"' },
  { from: 'think', to: 'end' },
  { from: 'act', to: 'think' },
];
export function harnesysGraphOf(doc: StudioGraphDocument): HarnesysGraph {
  return { nodes: doc.nodes, edges: doc.edges };
}
export function defaultReactGraph(): StudioGraphDocument {
  return {
    nodes: { ...DEFAULT_REACT_NODES },
    edges: DEFAULT_REACT_EDGES.map((edge) => ({ ...edge })),
  };
}
export const ROUTE_DEFAULT_HANDLE = 'route:__default__';
export function routeHandleExpr(routeKey: string): string {
  return `$output.route = "${routeKey}"`;
}
function routeHandleOf(edge: Edge, sourceType: string | undefined): string | undefined {
  if (sourceType !== 'control:route') {
    return undefined;
  }
  const match =
    edge.when !== undefined
      ? /^\$output\.route\s*=\s*"([A-Za-z][A-Za-z0-9_-]*)"$/.exec(edge.when)
      : null;
  return match ? `route:${match[1]}` : ROUTE_DEFAULT_HANDLE;
}
export function toFlow(doc: StudioGraphDocument): {
  nodes: AgentGraphFlowNode[];
  edges: AgentGraphFlowEdge[];
} {
  const rankdir = doc.layout?.rankdir ?? 'TB';
  const positions = doc.layout?.positions ?? {};
  const nodes: AgentGraphFlowNode[] = Object.entries(doc.nodes).map(([id, spec]) => {
    const position = positions[id] ?? { x: 0, y: 0 };
    return {
      id,
      type: 'agent-graph-node',
      position,
      data: { spec, rankdir, ...(doc.primary !== undefined ? { primary: doc.primary } : {}) },
    };
  });
  const keys = edgeLabelKeys(doc.edges.map((edge) => [edge.from, edge.to]));
  const edges: AgentGraphFlowEdge[] = doc.edges.map((edge, index) => {
    const labelKey = keys[index];
    const label = labelKey === undefined ? undefined : doc.layout?.labels?.[labelKey];
    const handle = routeHandleOf(edge, doc.nodes[edge.from]?.type);
    return {
      id: `e-${index}-${edge.from}-${edge.to}`,
      source: edge.from,
      target: edge.to,
      ...(handle !== undefined ? { sourceHandle: handle } : {}),
      data: {
        ...(edge.when !== undefined ? { when: edge.when } : {}),
        ...(labelKey !== undefined ? { labelKey } : {}),
        ...(label !== undefined ? { label } : {}),
      },
    };
  });
  return { nodes, edges };
}
function labelsOf(edges: AgentGraphFlowEdge[]): Record<string, GraphNodePosition> {
  const labels: Record<string, GraphNodePosition> = {};
  for (const edge of edges) {
    const { labelKey, label } = edge.data;
    if (labelKey !== undefined && label !== undefined) {
      labels[labelKey] = label;
    }
  }
  return labels;
}
export function fromFlow(
  nodes: AgentGraphFlowNode[],
  edges: AgentGraphFlowEdge[],
  rankdir: GraphRankdir,
): StudioGraphDocument {
  const graphNodes: Record<string, Node> = {};
  const positions: Record<string, GraphNodePosition> = {};
  for (const node of nodes) {
    graphNodes[node.id] = node.data.spec;
    positions[node.id] = { x: node.position.x, y: node.position.y };
  }
  const graphEdges: Edge[] = edges.map((edge) => {
    const when = edge.data?.when;
    if (when !== undefined && when !== '') {
      return { from: edge.source, to: edge.target, when };
    }
    return { from: edge.source, to: edge.target };
  });
  const labels = labelsOf(edges);
  return {
    nodes: graphNodes,
    edges: graphEdges,
    layout: { rankdir, positions, ...(Object.keys(labels).length > 0 ? { labels } : {}) },
  };
}
export function withFlowEdge(
  edges: AgentGraphFlowEdge[],
  index: number,
  edge: Edge,
): AgentGraphFlowEdge[] {
  return edges.map((item, i) =>
    i === index
      ? {
          ...item,
          source: edge.from,
          target: edge.to,
          data: edge.when !== undefined ? { when: edge.when } : {},
        }
      : item,
  );
}
export function ensurePositions(doc: StudioGraphDocument): StudioGraphDocument {
  const rankdir = doc.layout?.rankdir ?? 'TB';
  const positions = doc.layout?.positions;
  const labels = doc.layout?.labels;
  const nodeIds = Object.keys(doc.nodes);
  const hasAll = positions !== undefined && nodeIds.every((id) => positions[id] !== undefined);
  if (hasAll && positions) {
    return {
      ...doc,
      layout: { rankdir, positions, ...(labels ? { labels } : {}) },
    };
  }
  const laidOut = layoutGraph(
    nodeIds.map((id) => ({ id })),
    doc.edges.map((edge) => ({ source: edge.from, target: edge.to })),
    rankdir,
  );
  return {
    ...doc,
    layout: { rankdir, positions: laidOut },
  };
}
export function withDefaultEdges(
  nodes: AgentGraphFlowNode[],
  edges: AgentGraphFlowEdge[],
  added: AgentGraphFlowNode,
): AgentGraphFlowEdge[] {
  const type = added.data.spec.type;
  if (type === 'core:start') {
    return edges;
  }
  const source =
    nodes.find((node) => node.data.spec.type === 'core:start') ??
    nodes.find((node) => node.data.spec.type !== 'core:end');
  if (!source) {
    return edges;
  }
  const defaultOut = edges.find(
    (edge) => edge.source === source.id && (edge.data?.when === undefined || edge.data.when === ''),
  );
  const stamp = Date.now();
  if (defaultOut && type !== 'core:end') {
    return [
      ...edges.filter((edge) => edge.id !== defaultOut.id),
      {
        id: `e-${stamp}-${source.id}-${added.id}`,
        source: source.id,
        target: added.id,
        ...(defaultOut.sourceHandle ? { sourceHandle: defaultOut.sourceHandle } : {}),
        ...(defaultOut.targetHandle ? { targetHandle: defaultOut.targetHandle } : {}),
        data: {},
      },
      {
        id: `e-${stamp}-${added.id}-${defaultOut.target}`,
        source: added.id,
        target: defaultOut.target,
        ...(type === 'control:route' ? { sourceHandle: ROUTE_DEFAULT_HANDLE } : {}),
        data: defaultOut.data ?? {},
      },
    ];
  }
  return [
    ...edges,
    {
      id: `e-${stamp}-${source.id}-${added.id}`,
      source: source.id,
      target: added.id,
      data: {},
    },
  ];
}
export function primaryAfterNodes(
  nodes: AgentGraphFlowNode[],
  current: string | undefined,
): string | undefined {
  if (current !== undefined && nodes.some((node) => node.id === current)) {
    return current;
  }
  return nodes.find((node) => node.data.spec.type === 'llm:generate')?.id;
}
export function withDefaultModel(node: Node, ref: AgentModelRef | undefined): Node {
  if (ref === undefined) {
    return node;
  }
  if (node.type !== 'llm:generate' && node.type !== 'control:route') {
    return node;
  }
  return { ...node, model: ref };
}
