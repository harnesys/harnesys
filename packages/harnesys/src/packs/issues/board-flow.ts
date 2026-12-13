import type {
  AssignmentTarget,
  BoardFlow,
  BoardFlowEdge,
  BoardFlowMode,
  BoardFlowNode,
  BoardFlowWarning,
  BoardRule,
  RuleAction,
  RunSettledOutcome,
  RunSettledTrigger,
  StatusCategory,
} from '@harnesys/contracts';
import { RUN_SETTLED_OUTCOMES } from '@harnesys/contracts';
import type { IssueBoardRecord } from '../../ports/issue-tracker.ts';

interface FlowStatus {
  key: string;
  label: string;
  category: StatusCategory;
  order: number;
  isEntry: boolean;
  maxRunsPerStatus?: number | null;
}

interface FlowEdgeSource {
  rule: BoardRule;
  trigger: RunSettledTrigger;
}

interface SharedOutcomeGroup {
  fromStatusKey: string | null;
  outcome: RunSettledOutcome;
  edges: BoardFlowEdge[];
}

type AmbiguousWarning = Extract<BoardFlowWarning, { kind: 'ambiguous-edge' }>;

function assignTargetOf(actions: RuleAction[]): AssignmentTarget | null {
  for (const action of actions) {
    if (action.type === 'assign') {
      return action.target;
    }
  }
  return null;
}
function setStatusTargets(actions: RuleAction[]): string[] {
  return actions.flatMap((action) => (action.type === 'set_status' ? [action.statusKey] : []));
}
function settleSources(rules: BoardRule[]): FlowEdgeSource[] {
  return rules.flatMap((rule) =>
    rule.trigger.type === 'run_settled' ? [{ rule, trigger: rule.trigger }] : [],
  );
}
function nodeOf(status: FlowStatus, rules: BoardRule[]): BoardFlowNode {
  const executor = rules.find(
    (rule) =>
      rule.enabled &&
      rule.trigger.type === 'status_entered' &&
      rule.trigger.statusKey === status.key &&
      assignTargetOf(rule.actions) !== null,
  );
  return {
    statusKey: status.key,
    label: status.label,
    category: status.category,
    entry: status.isEntry,
    maxRunsPerStatus: status.maxRunsPerStatus ?? null,
    assignTarget: executor === undefined ? null : assignTargetOf(executor.actions),
  };
}

function edgesOf(source: FlowEdgeSource): BoardFlowEdge[] {
  const assignTarget = assignTargetOf(source.rule.actions);
  const targets = setStatusTargets(source.rule.actions);
  const base = {
    kind: 'run_settled' as const,
    fromStatusKey: source.trigger.statusKey ?? null,
    outcomes: source.trigger.outcomes,
    verdicts: source.trigger.verdicts ?? null,
    assignTarget,
    conditions: source.rule.conditions,
    ruleId: source.rule.id,
    enabled: source.rule.enabled,
  };
  if (targets.length === 0) {
    return assignTarget === null ? [] : [{ ...base, toStatusKey: null, retry: true }];
  }
  return targets.map((toStatusKey) => ({ ...base, toStatusKey, retry: false }));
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
        message: `settle rule ${edge.ruleId} has no source column (global): it applies to a card in any column — pin it with statusKey to make the transition column-specific`,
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
        message: `settle rule ${rule.id} declares ${targets.length} transitions (${targets.join(', ')}); the destination of a settled run is ambiguous — keep one set_status per rule`,
        statusKey: trigger.statusKey ?? null,
        ruleIds: [rule.id],
        targetStatusKeys: targets,
      },
    ];
  });
}

function verdictsOverlap(left: string[] | null, right: string[] | null): boolean {
  if (left === null || right === null) {
    return true;
  }
  const listed = new Set(right);
  return left.some((verdict) => listed.has(verdict));
}

function overlapComponents(group: SharedOutcomeGroup): BoardFlowEdge[][] {
  const components: BoardFlowEdge[][] = [];
  for (const edge of group.edges) {
    const touching = components.filter((component) =>
      component.some((member) => verdictsOverlap(edge.verdicts, member.verdicts)),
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

function addGroupEdge(
  groups: Map<string, SharedOutcomeGroup>,
  source: string | null,
  outcome: RunSettledOutcome,
  edge: BoardFlowEdge,
): void {
  const key = `${source ?? ''}\u0000${outcome}`;
  const group = groups.get(key) ?? { fromStatusKey: source, outcome, edges: [] };
  group.edges.push(edge);
  groups.set(key, group);
}

function componentWarnings(group: SharedOutcomeGroup): AmbiguousWarning[] {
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
        message: `outcome ${group.outcome} in ${source} maps to both ${targets.join(' and ')} (rules ${ruleIds.join(', ')}); runs without a verdict and runs with overlapping verdicts match more than one target — keep one target per source, outcome and verdict, or use disjoint verdicts`,
        statusKey: group.fromStatusKey,
        ruleIds,
        targetStatusKeys: targets,
      },
    ];
  });
}

function sharedOutcomeWarnings(edges: BoardFlowEdge[]): AmbiguousWarning[] {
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
        addGroupEdge(groups, source, outcome, edge);
      }
    }
  }
  return [...groups.values()].flatMap(componentWarnings);
}

function ambiguityWarnings(sources: FlowEdgeSource[], edges: BoardFlowEdge[]): AmbiguousWarning[] {
  const deduped = new Map<string, AmbiguousWarning>();
  for (const warning of [...multiTargetWarnings(sources), ...sharedOutcomeWarnings(edges)]) {
    const key = `${warning.statusKey ?? ''}\u0000${warning.ruleIds.join(',')}`;
    if (!deduped.has(key)) {
      deduped.set(key, warning);
    }
  }
  return [...deduped.values()];
}

function nodeWarnings(nodes: BoardFlowNode[], edges: BoardFlowEdge[]): BoardFlowWarning[] {
  return nodes.flatMap((node): BoardFlowWarning[] => {
    if (node.category !== 'started') {
      return [];
    }
    const outgoing = edges.filter(
      (edge) =>
        edge.enabled && (edge.fromStatusKey === node.statusKey || edge.fromStatusKey === null),
    );
    if (node.assignTarget === null) {
      return [
        {
          kind: 'missing-executor' as const,
          message: `started column ${node.statusKey} has no assign rule; a card moved here will not start a run — add a status_entered assign rule`,
          statusKey: node.statusKey,
        },
      ];
    }
    if (outgoing.length === 0) {
      return [
        {
          kind: 'dead-end' as const,
          message: `started column ${node.statusKey} assigns an executor but declares no settle edge; when its run finishes the card stays there — add a run_settled rule with set_status or an assign-only retry rule`,
          statusKey: node.statusKey,
        },
      ];
    }
    const covered = new Set(outgoing.flatMap((edge) => edge.outcomes));
    const missingOutcomes = RUN_SETTLED_OUTCOMES.filter((outcome) => !covered.has(outcome));
    if (missingOutcomes.length === 0) {
      return [];
    }
    return [
      {
        kind: 'missing-outcome' as const,
        message: `started column ${node.statusKey} has no settle edge for ${missingOutcomes.join(', ')}; a run ending with these outcomes leaves the card in place — cover every outcome or move the card manually`,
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
    message: `settle rule ${ruleId} references ${[...missing].join(', ')}, which no longer exists on the board; the engine skips the rule as dead-ref when it fires — update the rule with board_rule_save or re-add the status`,
    ruleId,
    missingStatusKeys: [...missing],
  }));
}

export function projectBoardFlow(board: IssueBoardRecord): BoardFlow {
  const rules = [...board.rules].sort((left, right) => left.position - right.position);
  const sources = settleSources(rules);
  const edges = sources.flatMap(edgesOf);
  const nodes = [...board.statuses]
    .sort((left, right) => left.order - right.order)
    .map((status) => nodeOf(status, rules));
  const mode: BoardFlowMode = sources.some(
    (source) => source.rule.enabled && setStatusTargets(source.rule.actions).length > 0,
  )
    ? 'flow'
    : 'manual';
  const warnings =
    mode === 'flow'
      ? [
          ...globalEdgeWarnings(edges),
          ...deadRefWarnings(edges, new Set(board.statuses.map((status) => status.key))),
          ...ambiguityWarnings(sources, edges),
          ...nodeWarnings(nodes, edges),
          ...conflictingAssignWarnings(nodes, rules),
        ]
      : [];
  return { boardId: board.id, mode, nodes, edges, warnings };
}
