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
  if (ruleIds[0] !== undefined) {
    const rule = rules.find((entry) => entry.id === ruleIds[0]);
    if (rule?.trigger.type === 'script_settled' || rule?.trigger.type === 'workflow_settled') {
      const statusKey = rule.trigger.statusKey;
      if (statusKey !== undefined && flow.nodes.some((node) => node.statusKey === statusKey)) {
        return { kind: 'node', id: statusKey };
      }
    }
    if (rule !== undefined) {
      return { kind: 'edge', id: ruleIds[0] };
    }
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

function scriptStatusKeys(flow: BoardFlow, ruleIds: string[]): string[] {
  const statusKeys = new Set<string>();
  const ruleSet = new Set(ruleIds);
  for (const script of flow.scripts ?? []) {
    const touchesRule =
      ruleSet.has(script.ruleId) || script.branches.some((branch) => ruleSet.has(branch.ruleId));
    if (!touchesRule) {
      continue;
    }
    if (script.statusKey !== null) {
      statusKeys.add(script.statusKey);
    }
    for (const branch of script.branches) {
      if (branch.fromStatusKey !== null) {
        statusKeys.add(branch.fromStatusKey);
      }
      if (branch.toStatusKey !== null) {
        statusKeys.add(branch.toStatusKey);
      }
    }
  }
  for (const workflow of flow.workflows ?? []) {
    const touchesRule =
      ruleSet.has(workflow.ruleId) ||
      workflow.branches.some((branch) => ruleSet.has(branch.ruleId));
    if (!touchesRule) {
      continue;
    }
    if (workflow.statusKey !== null) {
      statusKeys.add(workflow.statusKey);
    }
    for (const branch of workflow.branches) {
      if (branch.fromStatusKey !== null) {
        statusKeys.add(branch.fromStatusKey);
      }
      if (branch.toStatusKey !== null) {
        statusKeys.add(branch.toStatusKey);
      }
    }
  }
  return [...statusKeys].filter((key) => flow.nodes.some((node) => node.statusKey === key));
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
  for (const key of scriptStatusKeys(flow, focusedRuleIds)) {
    nodeIds.add(key);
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
  if (rule.trigger.type === 'script_settled' || rule.trigger.type === 'workflow_settled') {
    const statusKeys = new Set<string>(scriptStatusKeys(flow, [rule.id]));
    const triggerStatusKey = rule.trigger.statusKey;
    if (
      triggerStatusKey !== undefined &&
      flow.nodes.some((node) => node.statusKey === triggerStatusKey)
    ) {
      statusKeys.add(triggerStatusKey);
    }
    const keys = [...statusKeys];
    return { selection: null, ruleIds: [], statusKeys: keys, fitIds: fitIdsOf(flow, keys) };
  }
  const ruleIds = flow.edges.filter((edge) => edge.ruleId === rule.id).map((edge) => edge.ruleId);
  const keys = scriptStatusKeys(flow, [rule.id]);
  if (ruleIds.length === 0) {
    return { selection: null, ruleIds: [], statusKeys: keys, fitIds: fitIdsOf(flow, keys) };
  }
  return {
    selection: null,
    ruleIds: [rule.id],
    statusKeys: keys,
    fitIds: fitIdsOf(flow, [...edgeNodeIds(flow, [rule.id]), ...keys]),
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
  for (const key of scriptStatusKeys(flow, ruleIds)) {
    statusKeys.add(key);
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
