import type { BoardFlowEdge, BoardFlowWarning, RuleCondition } from '@harnesys/contracts';

interface Transition {
  fromStatusKey: string;
  toStatusKey: string;
  ruleId: string;
  conditions: RuleCondition[];
}

interface CycleScan {
  adjacency: Map<string, string[]>;
  indices: Map<string, number>;
  lowLinks: Map<string, number>;
  onStack: Set<string>;
  stack: string[];
  components: string[][];
  nextIndex: number;
}

function transitionsOf(edges: BoardFlowEdge[]): Transition[] {
  return edges.flatMap((edge) =>
    edge.enabled && !edge.retry && edge.fromStatusKey !== null && edge.toStatusKey !== null
      ? [
          {
            fromStatusKey: edge.fromStatusKey,
            toStatusKey: edge.toStatusKey,
            ruleId: edge.ruleId,
            conditions: edge.conditions,
          },
        ]
      : [],
  );
}

function adjacencyOf(transitions: Transition[]): Map<string, string[]> {
  const adjacency = new Map<string, string[]>();
  for (const transition of transitions) {
    const next = adjacency.get(transition.fromStatusKey) ?? [];
    if (!next.includes(transition.toStatusKey)) {
      next.push(transition.toStatusKey);
    }
    adjacency.set(transition.fromStatusKey, next);
    if (!adjacency.has(transition.toStatusKey)) {
      adjacency.set(transition.toStatusKey, []);
    }
  }
  return adjacency;
}

function popComponent(node: string, stack: string[], onStack: Set<string>): string[] {
  const component: string[] = [];
  let member = stack.pop();
  while (member !== undefined) {
    onStack.delete(member);
    component.push(member);
    if (member === node) {
      break;
    }
    member = stack.pop();
  }
  return component;
}

function relaxLowLink(scan: CycleScan, node: string, target: number): void {
  scan.lowLinks.set(node, Math.min(scan.lowLinks.get(node) ?? 0, target));
}

function scanVisit(scan: CycleScan, node: string): void {
  scan.indices.set(node, scan.nextIndex);
  scan.lowLinks.set(node, scan.nextIndex);
  scan.nextIndex += 1;
  scan.stack.push(node);
  scan.onStack.add(node);
  for (const next of scan.adjacency.get(node) ?? []) {
    if (!scan.indices.has(next)) {
      scanVisit(scan, next);
      relaxLowLink(scan, node, scan.lowLinks.get(next) ?? 0);
    } else if (scan.onStack.has(next)) {
      relaxLowLink(scan, node, scan.indices.get(next) ?? 0);
    }
  }
  if (scan.lowLinks.get(node) !== scan.indices.get(node)) {
    return;
  }
  const component = popComponent(node, scan.stack, scan.onStack);
  if (component.length > 1) {
    scan.components.push(component);
  }
}

function cyclicComponents(transitions: Transition[]): string[][] {
  const scan: CycleScan = {
    adjacency: adjacencyOf(transitions),
    indices: new Map(),
    lowLinks: new Map(),
    onStack: new Set(),
    stack: [],
    components: [],
    nextIndex: 0,
  };
  for (const node of scan.adjacency.keys()) {
    if (!scan.indices.has(node)) {
      scanVisit(scan, node);
    }
  }
  return scan.components;
}

export function unboundedCycleWarnings(
  edges: BoardFlowEdge[],
  statusOrder: ReadonlyMap<string, number>,
): BoardFlowWarning[] {
  const transitions = transitionsOf(edges);
  return cyclicComponents(transitions).flatMap((component): BoardFlowWarning[] => {
    const members = new Set(component);
    const statusKeys = [...component].sort(
      (left, right) =>
        (statusOrder.get(left) ?? 0) - (statusOrder.get(right) ?? 0) || left.localeCompare(right),
    );
    const internal = transitions.filter(
      (transition) => members.has(transition.fromStatusKey) && members.has(transition.toStatusKey),
    );
    const exits = transitions.filter(
      (transition) => members.has(transition.fromStatusKey) && !members.has(transition.toStatusKey),
    );
    if (exits.some((exit) => exit.conditions.some((condition) => condition.type === 'attempts'))) {
      return [];
    }
    const route = statusKeys.join(' → ');
    return [
      {
        kind: 'unbounded-cycle' as const,
        message: `settle edges form a cycle ${route}; ${
          exits.length === 0 ? 'nothing leaves the loop' : 'no exit carries an attempts condition'
        }, so a card can repeat it until the column run cap stops it as blocked — add an attempts condition to the edge that leaves the loop (for example attempts gte N to the triage column)`,
        statusKeys,
        ruleIds: [...new Set(internal.map((transition) => transition.ruleId))].sort(),
      },
    ];
  });
}
