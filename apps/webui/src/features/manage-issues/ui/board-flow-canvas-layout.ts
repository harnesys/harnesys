import type { ActorPublic, BoardFlow, BoardFlowNode } from '@harnesys/contracts';
import type { BoardStatus } from '@harnesys/studio-shared';
import { MarkerType } from '@xyflow/react';
import type { Department } from '@/entities/department';
import { layoutGraph } from '@/features/manage-agent/model/agent-graph-layout';
import {
  type BoardFlowEdgeTone,
  type BoardFlowSelection,
  edgeKey,
  edgeLabel,
  edgeTone,
  flowEdgeEndpoints,
  flowEdgeHandleIds,
  GLOBAL_NODE_ID,
  warningTouchesStatus,
} from '../model/board-flow';
import type { BoardFlowNodePosition } from '../model/board-flow-layout.store';
import {
  BOARD_NODE_HEIGHT,
  BOARD_NODE_WIDTH,
  placeBoardFlowEdges,
} from '../model/board-flow-routing';
import { assignTargetLabel } from '../model/rule-targets';
import type { BoardFlowCanvasEdge } from './board-flow-edge';
import type { BoardFlowCanvasNode } from './board-flow-node';

const GLOBAL_NODE: BoardFlowNode = {
  statusKey: GLOBAL_NODE_ID,
  label: 'Any column (global edge)',
  category: 'backlog',
  entry: false,
  maxRunsPerStatus: null,
  maxConcurrentRuns: null,
  assignTarget: null,
  gates: [],
  outcomes: [],
};

function nodeExecutorLabel(
  node: BoardFlowNode,
  actors: readonly ActorPublic[],
  departments: Department[],
): string {
  if (node.gates.length > 0) {
    return `Gate: ${node.gates.map((gate) => `${gate.kind} ${gate.step}`).join(', ')}`;
  }
  if (node.assignTarget === null) {
    return 'No assign rule';
  }
  return assignTargetLabel(node.assignTarget, actors, departments);
}

interface LayoutTransition {
  id: string;
  source: string;
  target: string;
}

export interface FlowHandleTop {
  source: number;
  target: number;
}

export function flowHandleTops(flow: BoardFlow): Map<string, FlowHandleTop> {
  const sourceGroups = new Map<string, string[]>();
  const targetGroups = new Map<string, string[]>();
  for (const edge of flow.edges) {
    const id = edgeKey(edge);
    const { source, target } = flowEdgeEndpoints(edge);
    sourceGroups.set(source, [...(sourceGroups.get(source) ?? []), id]);
    targetGroups.set(target, [...(targetGroups.get(target) ?? []), id]);
  }
  const sourceIndex = new Map<string, { index: number; count: number }>();
  const targetIndex = new Map<string, { index: number; count: number }>();
  for (const ids of sourceGroups.values()) {
    for (const [index, id] of ids.entries()) {
      sourceIndex.set(id, { index, count: ids.length });
    }
  }
  for (const ids of targetGroups.values()) {
    for (const [index, id] of ids.entries()) {
      targetIndex.set(id, { index, count: ids.length });
    }
  }
  const tops = new Map<string, FlowHandleTop>();
  for (const edge of flow.edges) {
    const id = edgeKey(edge);
    const source = sourceIndex.get(id);
    const target = targetIndex.get(id);
    tops.set(id, {
      source: (((source?.index ?? 0) + 1) / ((source?.count ?? 1) + 1)) * 100,
      target: (((target?.index ?? 0) + 1) / ((target?.count ?? 1) + 1)) * 100,
    });
  }
  return tops;
}

export function transitionsOf(flow: BoardFlow): {
  transitions: LayoutTransition[];
  hasGlobal: boolean;
} {
  const transitions: LayoutTransition[] = [];
  let hasGlobal = false;
  for (const edge of flow.edges) {
    const { source, target } = flowEdgeEndpoints(edge);
    if (edge.fromStatusKey === null) {
      hasGlobal = true;
    }
    transitions.push({ id: edgeKey(edge), source, target });
  }
  return { transitions, hasGlobal };
}

export function toCanvasNodes(input: {
  flow: BoardFlow;
  statuses: BoardStatus[];
  issues: { statusKey: string }[];
  actors: readonly ActorPublic[];
  departments: Department[];
  savedPositions: Record<string, BoardFlowNodePosition>;
  highlightedStatusKeys?: ReadonlySet<string>;
}): BoardFlowCanvasNode[] {
  const { flow, statuses, issues, actors, departments, savedPositions } = input;
  const { transitions, hasGlobal } = transitionsOf(flow);
  const nodes = hasGlobal ? [...flow.nodes, GLOBAL_NODE] : flow.nodes;
  const layout = layoutGraph(
    nodes.map((node) => ({ id: node.statusKey })),
    transitions,
    'LR',
    { width: BOARD_NODE_WIDTH, height: BOARD_NODE_HEIGHT },
    { nodesep: 140, ranksep: 260, marginx: 60, marginy: 60 },
  );
  const cardCounts = new Map<string, number>();
  for (const issue of issues) {
    cardCounts.set(issue.statusKey, (cardCounts.get(issue.statusKey) ?? 0) + 1);
  }
  const handleTops = flowHandleTops(flow);
  const sourceHandles = new Map<string, { id: string; top: number }[]>();
  const targetHandles = new Map<string, { id: string; top: number }[]>();
  for (const edge of flow.edges) {
    const id = edgeKey(edge);
    const endpoints = flowEdgeEndpoints(edge);
    const handles = flowEdgeHandleIds(edge);
    const tops = handleTops.get(id) ?? { source: 50, target: 50 };
    sourceHandles.set(endpoints.source, [
      ...(sourceHandles.get(endpoints.source) ?? []),
      { id: handles.source, top: tops.source },
    ]);
    targetHandles.set(endpoints.target, [
      ...(targetHandles.get(endpoints.target) ?? []),
      { id: handles.target, top: tops.target },
    ]);
  }
  return nodes.map((node) => {
    const status = statuses.find((entry) => entry.key === node.statusKey);
    const warningCount = flow.warnings.filter((warning) =>
      warningTouchesStatus(warning, node.statusKey),
    ).length;
    return {
      id: node.statusKey,
      type: 'board-flow-node',
      position: savedPositions[node.statusKey] ?? layout[node.statusKey] ?? { x: 0, y: 0 },
      data: {
        flowNode: node,
        statusColor: status?.color ?? '#94a3b8',
        executorLabel: nodeExecutorLabel(node, actors, departments),
        cardCount: cardCounts.get(node.statusKey) ?? 0,
        warningCount,
        focused: false,
        highlighted: input.highlightedStatusKeys?.has(node.statusKey) ?? false,
        sourceHandles: sourceHandles.get(node.statusKey) ?? [],
        targetHandles: targetHandles.get(node.statusKey) ?? [],
      },
    };
  });
}

function markerColorOf(tone: BoardFlowEdgeTone): string {
  if (tone === 'success') {
    return 'var(--flow-edge-success)';
  }
  return tone === 'failure' ? 'var(--flow-edge-failure)' : 'var(--flow-edge-mixed)';
}

export function toCanvasEdges(input: {
  flow: BoardFlow;
  nodes: { id: string; position: BoardFlowNodePosition }[];
  selection: BoardFlowSelection | null;
  warningRuleIds: ReadonlySet<string>;
  focusedRuleIds: ReadonlySet<string>;
  highlightedRuleIds?: ReadonlySet<string>;
}): BoardFlowCanvasEdge[] {
  const { flow, selection, warningRuleIds, focusedRuleIds } = input;
  const labels = new Map(flow.edges.map((edge) => [edgeKey(edge), edgeLabel(edge)] as const));
  const handleTops = flowHandleTops(flow);
  const placements = placeBoardFlowEdges({
    edges: flow.edges.map((edge) => {
      const id = edgeKey(edge);
      const endpoints = flowEdgeEndpoints(edge);
      const tops = handleTops.get(id) ?? { source: 50, target: 50 };
      return {
        id,
        source: endpoints.source,
        target: endpoints.target,
        sourceTop: tops.source,
        targetTop: tops.target,
      };
    }),
    labels,
    nodes: input.nodes,
  });
  return flow.edges.map((edge) => {
    const id = edgeKey(edge);
    const endpoints = flowEdgeEndpoints(edge);
    const handles = flowEdgeHandleIds(edge);
    const placement = placements.get(id) ?? { route: { kind: 'straight' as const }, labelAt: 0.5 };
    const tone = edgeTone(edge);
    return {
      id,
      source: endpoints.source,
      target: endpoints.target,
      sourceHandle: handles.source,
      targetHandle: handles.target,
      type: 'board-flow-edge',
      selected: selection?.kind === 'edge' && selection.id === edge.ruleId,
      markerEnd: {
        type: MarkerType.ArrowClosed,
        width: 14,
        height: 14,
        color: markerColorOf(tone),
      },
      data: {
        label: labels.get(id) ?? '',
        labelAt: placement.labelAt,
        route: placement.route,
        tone,
        disabled: !edge.enabled,
        retry: edge.retry,
        warned: warningRuleIds.has(edge.ruleId),
        focused: focusedRuleIds.has(edge.ruleId),
        highlighted: input.highlightedRuleIds?.has(edge.ruleId) ?? false,
      },
    };
  });
}

export function positionsOf(nodes: BoardFlowCanvasNode[]): Record<string, BoardFlowNodePosition> {
  return Object.fromEntries(nodes.map((node) => [node.id, node.position] as const));
}
