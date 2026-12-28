import type {
  AttemptsCondition,
  BoardFlowEdge,
  BoardFlowNode,
  BoardFlowWarning,
  BoardRule,
  RunSettledOutcome,
} from '@harnesys/contracts';
import { unboundedCycleWarnings } from './board-flow-cycles.ts';
import { assignTargetOf, type FlowEdgeSource, setStatusTargets } from './board-flow-edges.ts';
import { scriptWarnings } from './board-flow-script-warnings.ts';
import { workflowWarnings } from './board-flow-workflow-warnings.ts';

interface SharedOutcomeGroup {
  fromStatusKey: string | null;
  outcome: RunSettledOutcome;
  edges: BoardFlowEdge[];
}

type AmbiguousWarning = Extract<BoardFlowWarning, { kind: 'ambiguous-edge' }>;

function ruleRef(ruleId: string, rules: BoardRule[]): string {
  const index = rules.findIndex((rule) => rule.id === ruleId);
  if (index === -1) {
    return 'removed rule';
  }
  const rule = rules[index];
  return rule?.name ?? `#${index + 1}`;
}

function ruleRefs(ruleIds: string[], rules: BoardRule[]): string {
  const ordered = [...ruleIds].sort((left, right) => {
    const leftIndex = rules.findIndex((rule) => rule.id === left);
    const rightIndex = rules.findIndex((rule) => rule.id === right);
    return (
      (leftIndex === -1 ? Number.MAX_SAFE_INTEGER : leftIndex) -
      (rightIndex === -1 ? Number.MAX_SAFE_INTEGER : rightIndex)
    );
  });
  return ordered.map((ruleId) => ruleRef(ruleId, rules)).join(', ');
}

function globalEdgeWarnings(edges: BoardFlowEdge[]): BoardFlowWarning[] {
  const seen = new Set<string>();
  return edges.flatMap((edge) => {
    if (!edge.enabled || edge.fromStatusKey !== null || seen.has(edge.ruleId)) {
      return [];
    }
    seen.add(edge.ruleId);
    return [
      {
        kind: 'global-edge' as const,
        message:
          'this settle rule has no source column (global): it applies to a card in any column — pin it to a source column to make the transition column-specific',
        ruleId: edge.ruleId,
        toStatusKey: edge.toStatusKey,
      },
    ];
  });
}

function multiTargetWarnings(sources: FlowEdgeSource[]): AmbiguousWarning[] {
  return sources.flatMap(({ rule, trigger }) => {
    const targets = setStatusTargets(rule.actions);
    if (!rule.enabled || targets.length < 2) {
      return [];
    }
    return [
      {
        kind: 'ambiguous-edge' as const,
        message: `this settle rule declares ${targets.length} transitions (${targets.join(', ')}); the destination of a settled run is ambiguous — keep one set_status per rule`,
        statusKey: trigger.statusKey ?? null,
        ruleIds: [rule.id],
        targetStatusKeys: targets,
      },
    ];
  });
}

function attemptsBoundsDisjoint(left: AttemptsCondition, right: AttemptsCondition): boolean {
  if (left.scope !== right.scope) {
    return false;
  }
  switch (left.op) {
    case 'lt':
      return right.op !== 'lt' && right.value >= left.value;
    case 'gte':
      return (
        (right.op === 'lt' && left.value >= right.value) ||
        (right.op === 'eq' && right.value < left.value)
      );
    case 'eq':
      if (right.op === 'lt') {
        return left.value >= right.value;
      }
      if (right.op === 'gte') {
        return left.value < right.value;
      }
      return left.value !== right.value;
  }
}

function attemptsExclusive(left: BoardFlowEdge, right: BoardFlowEdge): boolean {
  const leftBounds = left.conditions.filter(
    (condition): condition is AttemptsCondition => condition.type === 'attempts',
  );
  const rightBounds = right.conditions.filter(
    (condition): condition is AttemptsCondition => condition.type === 'attempts',
  );
  return leftBounds.some((leftBound) =>
    rightBounds.some((rightBound) => attemptsBoundsDisjoint(leftBound, rightBound)),
  );
}

function labelsExclusive(left: BoardFlowEdge, right: BoardFlowEdge): boolean {
  const required = (edge: BoardFlowEdge, type: 'has_label' | 'has_not_label') =>
    new Set(
      edge.conditions.flatMap((condition) => (condition.type === type ? [condition.labelId] : [])),
    );
  const leftHas = required(left, 'has_label');
  const leftNot = required(left, 'has_not_label');
  const rightHas = required(right, 'has_label');
  const rightNot = required(right, 'has_not_label');
  return (
    [...leftHas].some((labelId) => rightNot.has(labelId)) ||
    [...leftNot].some((labelId) => rightHas.has(labelId))
  );
}

function verdictsOverlap(left: BoardFlowEdge, right: BoardFlowEdge): boolean {
  if (attemptsExclusive(left, right) || labelsExclusive(left, right)) {
    return false;
  }
  if (left.noVerdict || right.noVerdict) {
    return (
      (left.noVerdict || left.verdicts === null) && (right.noVerdict || right.verdicts === null)
    );
  }
  if (left.verdicts === null || right.verdicts === null) {
    return true;
  }
  const listed = new Set(right.verdicts);
  return left.verdicts.some((verdict) => listed.has(verdict));
}

function overlapComponents(group: SharedOutcomeGroup): BoardFlowEdge[][] {
  const components: BoardFlowEdge[][] = [];
  for (const edge of group.edges) {
    const touching = components.filter((component) =>
      component.some((member) => verdictsOverlap(edge, member)),
    );
    if (touching.length === 0) {
      components.push([edge]);
      continue;
    }
    const merged = [...touching.flat(), edge];
    const rest = components.filter((component) => !touching.includes(component));
    components.length = 0;
    components.push(...rest, merged);
  }
  return components;
}

function pinnedSourcesOf(edges: BoardFlowEdge[]): string[] {
  const keys = edges.flatMap((edge) =>
    edge.enabled && !edge.retry && edge.fromStatusKey !== null ? [edge.fromStatusKey] : [],
  );
  return [...new Set(keys)];
}

function componentWarnings(group: SharedOutcomeGroup, rules: BoardRule[]): AmbiguousWarning[] {
  if (group.fromStatusKey !== null && group.edges.every((edge) => edge.fromStatusKey === null)) {
    return [];
  }
  return overlapComponents(group).flatMap((component) => {
    const targets = [
      ...new Set(
        component.flatMap((edge) => (edge.toStatusKey === null ? [] : [edge.toStatusKey])),
      ),
    ];
    if (targets.length < 2) {
      return [];
    }
    const ruleIds = [...new Set(component.map((edge) => edge.ruleId))].sort();
    const source = group.fromStatusKey ?? 'any column';
    return [
      {
        kind: 'ambiguous-edge' as const,
        message: `outcome ${group.outcome} in ${source} can reach more than one target: ${targets.join(', ')} (rules ${ruleRefs(ruleIds, rules)}); a run reaches both targets through an unfiltered edge, a no-verdict edge or overlapping verdicts — keep one target per source, outcome and verdict branch, use disjoint verdicts, at most one no-verdict branch, or mutually exclusive conditions (complementary attempts or has_label/has_not_label on the same label)`,
        statusKey: group.fromStatusKey,
        ruleIds,
        targetStatusKeys: targets,
      },
    ];
  });
}

function sharedOutcomeWarnings(edges: BoardFlowEdge[], rules: BoardRule[]): AmbiguousWarning[] {
  const pinnedSources = pinnedSourcesOf(edges);
  const groups = new Map<string, SharedOutcomeGroup>();
  for (const edge of edges) {
    if (!edge.enabled || edge.retry) {
      continue;
    }
    for (const source of edge.fromStatusKey === null
      ? [...pinnedSources, null]
      : [edge.fromStatusKey]) {
      for (const outcome of edge.outcomes) {
        const key = `${source ?? ''}\u0000${outcome}`;
        const group = groups.get(key) ?? { fromStatusKey: source, outcome, edges: [] };
        group.edges.push(edge);
        groups.set(key, group);
      }
    }
  }
  return [...groups.values()].flatMap((group) => componentWarnings(group, rules));
}

function ambiguityWarnings(
  sources: FlowEdgeSource[],
  edges: BoardFlowEdge[],
  rules: BoardRule[],
): AmbiguousWarning[] {
  const deduped = new Map<string, AmbiguousWarning>();
  for (const warning of [...multiTargetWarnings(sources), ...sharedOutcomeWarnings(edges, rules)]) {
    const key = `${warning.statusKey ?? ''}\u0000${warning.ruleIds.join(',')}`;
    deduped.set(key, deduped.get(key) ?? warning);
  }
  return [...deduped.values()];
}

function nodeWarnings(nodes: BoardFlowNode[]): BoardFlowWarning[] {
  return nodes.flatMap((node): BoardFlowWarning[] => {
    if (node.category !== 'started') {
      return [];
    }
    if (node.gates.length > 0) {
      return [];
    }
    if (node.assignTarget === null) {
      return [
        {
          kind: 'missing-executor' as const,
          message: `started column ${node.statusKey} has no assign rule; a card moved here will not start a run — add a status_entered assign rule`,
          statusKey: node.statusKey,
        },
      ];
    }
    const uncovered = node.outcomes.filter((entry) => entry.ruleIds.length === 0);
    if (uncovered.length === node.outcomes.length) {
      return [
        {
          kind: 'dead-end' as const,
          message: `started column ${node.statusKey} assigns an executor but declares no settle edge; when its run finishes the card stays there — add a run_settled rule with set_status or an assign-only retry rule`,
          statusKey: node.statusKey,
        },
      ];
    }
    const missingOutcomes = uncovered.map((entry) => entry.outcome);
    if (missingOutcomes.length === 0) {
      return [];
    }
    return [
      {
        kind: 'missing-outcome' as const,
        message: `started column ${node.statusKey} has no settle edge for ${missingOutcomes.join(', ')}; cover them with run_settled + set_status edges or an assign-only retry edge that handles it in place — a card an edge moves is not moved by hand`,
        statusKey: node.statusKey,
        missingOutcomes,
      },
    ];
  });
}

function conflictingAssignWarnings(nodes: BoardFlowNode[], rules: BoardRule[]): BoardFlowWarning[] {
  return nodes.flatMap((node) => {
    const ruleIds = rules
      .filter(
        (rule) =>
          rule.enabled &&
          rule.trigger.type === 'status_entered' &&
          rule.trigger.statusKey === node.statusKey &&
          rule.conditions.length === 0 &&
          assignTargetOf(rule.actions) !== null,
      )
      .map((rule) => rule.id);
    if (ruleIds.length < 2) {
      return [];
    }
    const decided = node.category === 'started' ? 'executor' : 'owner';
    return [
      {
        kind: 'conflicting-assign' as const,
        message: `column ${node.statusKey} has ${ruleIds.length} unconditional status_entered assign rules; only the first by position decides the ${decided} — remove the extra rules or add conditions`,
        statusKey: node.statusKey,
        ruleIds,
      },
    ];
  });
}

function deadRefWarnings(
  edges: BoardFlowEdge[],
  statusKeys: ReadonlySet<string>,
  rules: BoardRule[],
): BoardFlowWarning[] {
  const missingByRule = new Map<string, Set<string>>();
  for (const edge of edges) {
    if (!edge.enabled) {
      continue;
    }
    const missing = missingByRule.get(edge.ruleId) ?? new Set<string>();
    for (const key of [edge.fromStatusKey, edge.toStatusKey]) {
      if (key !== null && !statusKeys.has(key)) {
        missing.add(key);
      }
    }
    if (missing.size > 0) {
      missingByRule.set(edge.ruleId, missing);
    }
  }
  return [...missingByRule].map(([ruleId, missing]) => ({
    kind: 'dead-ref' as const,
    message: `settle rule ${ruleRef(ruleId, rules)} references ${[...missing].join(', ')}, which no longer exists on the board; a run that settles with this rule stays put — update the rule to an existing column or re-add the column`,
    ruleId,
    missingStatusKeys: [...missing],
  }));
}

export function boardFlowWarnings(input: {
  sources: FlowEdgeSource[];
  edges: BoardFlowEdge[];
  nodes: BoardFlowNode[];
  rules: BoardRule[];
  statusKeys: ReadonlySet<string>;
  statusOrder: ReadonlyMap<string, number>;
}): BoardFlowWarning[] {
  return [
    ...globalEdgeWarnings(input.edges),
    ...deadRefWarnings(input.edges, input.statusKeys, input.rules),
    ...unboundedCycleWarnings(input.edges, input.statusOrder),
    ...ambiguityWarnings(input.sources, input.edges, input.rules),
    ...nodeWarnings(input.nodes),
    ...conflictingAssignWarnings(input.nodes, input.rules),
    ...scriptWarnings(input.rules),
    ...workflowWarnings(input.rules),
  ];
}
