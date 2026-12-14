import type { BoardFlow, BoardFlowWarning, BoardRule } from '@harnesys/contracts';
import {
  type BoardFlowSelection,
  GLOBAL_NODE_ID,
  warningRuleIds,
  warningStatusKeys,
} from './board-flow';

export interface FlowFocus {
  selection: BoardFlowSelection | null;
  ruleIds: string[];
  statusKeys: string[];
  fitIds: string[];
}

function selectionForWarning(input: {
  flow: BoardFlow;
  rules: BoardRule[];
  ruleIds: string[];
  statusKeys: string[];
}): BoardFlowSelection | null {
  const { flow, rules, ruleIds, statusKeys } = input;
  const ruleEdge =
    ruleIds.length === 1 ? flow.edges.find((edge) => edge.ruleId === ruleIds[0]) : undefined;
  if (ruleEdge !== undefined) {
    return { kind: 'edge', id: ruleEdge.ruleId };
  }
  if (statusKeys[0] !== undefined) {
    return { kind: 'node', id: statusKeys[0] };
  }
  if (ruleIds[0] !== undefined && rules.some((rule) => rule.id === ruleIds[0])) {
    return { kind: 'edge', id: ruleIds[0] };
  }
  return null;
}

function fitIdsOf(flow: BoardFlow, nodeIds: Iterable<string>): string[] {
  return [...new Set(nodeIds)].filter(
    (id) => id === GLOBAL_NODE_ID || flow.nodes.some((node) => node.statusKey === id),
  );
}

function edgeNodeIds(flow: BoardFlow, ruleIds: string[]): string[] {
  const nodeIds = new Set<string>();
  for (const edge of flow.edges) {
    if (!ruleIds.includes(edge.ruleId)) {
      continue;
    }
    nodeIds.add(edge.fromStatusKey ?? GLOBAL_NODE_ID);
    if (edge.toStatusKey !== null) {
      nodeIds.add(edge.toStatusKey);
    }
  }
  return [...nodeIds];
}

export function resolveWarningFocus(
  flow: BoardFlow,
  rules: BoardRule[],
  warning: BoardFlowWarning,
): FlowFocus {
  const ruleIds = warningRuleIds(warning);
  const statusKeys = warningStatusKeys(warning);
  const selection = selectionForWarning({ flow, rules, ruleIds, statusKeys });
  const selectedNodeId = selection?.kind === 'node' ? selection.id : null;
  const focusedRuleIds =
    ruleIds.length > 0
      ? ruleIds
      : flow.edges
          .filter((edge) => edge.fromStatusKey === selectedNodeId)
          .map((edge) => edge.ruleId);
  const nodeIds = new Set<string>(statusKeys);
  if (selectedNodeId !== null) {
    nodeIds.add(selectedNodeId);
  }
  for (const id of edgeNodeIds(flow, focusedRuleIds)) {
    nodeIds.add(id);
  }
  return { selection, ruleIds: focusedRuleIds, statusKeys, fitIds: fitIdsOf(flow, nodeIds) };
}

export function resolveRuleFocus(flow: BoardFlow, rule: BoardRule): FlowFocus {
  if (rule.trigger.type === 'status_entered') {
    const statusKey = rule.trigger.statusKey;
    if (flow.nodes.some((node) => node.statusKey === statusKey)) {
      return { selection: null, ruleIds: [], statusKeys: [statusKey], fitIds: [statusKey] };
    }
    return { selection: null, ruleIds: [], statusKeys: [], fitIds: [] };
  }
  const ruleIds = flow.edges.filter((edge) => edge.ruleId === rule.id).map((edge) => edge.ruleId);
  if (ruleIds.length === 0) {
    return { selection: null, ruleIds: [], statusKeys: [], fitIds: [] };
  }
  return {
    selection: null,
    ruleIds: [rule.id],
    statusKeys: [],
    fitIds: fitIdsOf(flow, edgeNodeIds(flow, [rule.id])),
  };
}

export function resolveRuleHighlight(
  flow: BoardFlow,
  rules: BoardRule[],
  ruleIds: string[],
): FlowFocus {
  const ruleSet = new Set(ruleIds);
  const edgeIds = [
    ...new Set(flow.edges.filter((edge) => ruleSet.has(edge.ruleId)).map((edge) => edge.ruleId)),
  ];
  const statusKeys = new Set<string>();
  for (const ruleId of ruleIds) {
    const rule = rules.find((entry) => entry.id === ruleId);
    if (rule?.trigger.type === 'status_entered') {
      statusKeys.add(rule.trigger.statusKey);
    }
  }
  const fitIds = new Set<string>(statusKeys);
  for (const edge of flow.edges) {
    if (!ruleSet.has(edge.ruleId)) {
      continue;
    }
    fitIds.add(edge.fromStatusKey ?? GLOBAL_NODE_ID);
    if (edge.toStatusKey !== null) {
      fitIds.add(edge.toStatusKey);
    }
  }
  return {
    selection: null,
    ruleIds: edgeIds,
    statusKeys: [...statusKeys],
    fitIds: fitIdsOf(flow, fitIds),
  };
}
