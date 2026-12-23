import type {
  WorkflowGraph,
  WorkflowLimits,
  WorkflowNode,
  WorkflowValidationIssue,
} from '@harnesys/contracts';
import type { WorkflowDataVariable } from './validate-expressions.ts';
import { addValidationIssue, type IssuePath } from './validation-utils.ts';

export interface GraphValidationContext {
  issues: WorkflowValidationIssue[];
  limits: WorkflowLimits;
  maxGraphNesting: number;
  subflowDepth: number;
  maxSubflowDepth: number;
  knownWorkflowIds?: ReadonlySet<string>;
  knownWorkflowVersions?: ReadonlyMap<string, ReadonlySet<string>>;
  phaseIds: ReadonlySet<string>;
  allStepIds: ReadonlySet<string>;
}

export interface GraphScope {
  availableSteps: ReadonlySet<string>;
  variables: ReadonlySet<WorkflowDataVariable>;
}

export interface GraphAnalysis {
  reachable: Set<string>;
  order: string[];
  dominators: Map<string, Set<string>>;
  outgoing: Map<string, string[]>;
  byId: Map<string, { node: WorkflowNode; index: number }>;
}

export function collectGraphNodeIds(graph: WorkflowGraph, into: string[] = []): string[] {
  for (const node of graph.nodes) {
    into.push(node.id);
    if (node.type === 'parallel') {
      for (const branch of node.branches) {
        collectGraphNodeIds(branch.graph, into);
      }
    } else if (node.type === 'foreach' || node.type === 'loop') {
      collectGraphNodeIds(node.body, into);
    }
  }
  return into;
}

function collectAllNodes(graph: WorkflowGraph, into: WorkflowNode[] = []): WorkflowNode[] {
  for (const node of graph.nodes) {
    into.push(node);
    if (node.type === 'parallel') {
      for (const branch of node.branches) {
        collectAllNodes(branch.graph, into);
      }
    } else if (node.type === 'foreach' || node.type === 'loop') {
      collectAllNodes(node.body, into);
    }
  }
  return into;
}

export function countGraphNodes(graph: WorkflowGraph): number {
  return collectAllNodes(graph).length;
}

export function collectAllStepIds(graph: WorkflowGraph): Set<string> {
  return new Set(collectAllNodes(graph).map((node) => node.id));
}

function findCycle(nodes: string[], outgoing: Map<string, string[]>): string[] | null {
  const state = new Map<string, 'visiting' | 'done'>();
  const stack: string[] = [];
  const dfs = (node: string): string[] | null => {
    state.set(node, 'visiting');
    stack.push(node);
    for (const next of outgoing.get(node) ?? []) {
      const nextState = state.get(next);
      if (nextState === 'visiting') {
        const start = stack.indexOf(next);
        return [...stack.slice(start), next];
      }
      if (nextState !== 'done') {
        const found = dfs(next);
        if (found !== null) {
          return found;
        }
      }
    }
    stack.pop();
    state.set(node, 'done');
    return null;
  };
  for (const node of nodes) {
    if (!state.has(node)) {
      const found = dfs(node);
      if (found !== null) {
        return found;
      }
    }
  }
  return null;
}

function topologicalOrder(
  nodes: string[],
  outgoing: Map<string, string[]>,
  incoming: Map<string, string[]>,
  reachable: ReadonlySet<string>,
): string[] {
  const indegree = new Map<string, number>();
  for (const node of nodes) {
    if (!reachable.has(node)) {
      continue;
    }
    const preds = (incoming.get(node) ?? []).filter((pred) => reachable.has(pred));
    indegree.set(node, preds.length);
  }
  const indexOf = new Map(nodes.map((id, index) => [id, index]));
  const ready = nodes.filter((node) => reachable.has(node) && (indegree.get(node) ?? 0) === 0);
  ready.sort((a, b) => (indexOf.get(a) ?? 0) - (indexOf.get(b) ?? 0));
  const order: string[] = [];
  while (ready.length > 0) {
    const current = ready.shift() as string;
    order.push(current);
    for (const next of outgoing.get(current) ?? []) {
      if (!reachable.has(next)) {
        continue;
      }
      const remaining = (indegree.get(next) ?? 0) - 1;
      indegree.set(next, remaining);
      if (remaining === 0) {
        ready.push(next);
        ready.sort((a, b) => (indexOf.get(a) ?? 0) - (indexOf.get(b) ?? 0));
      }
    }
  }
  return order;
}

function computeDominators(
  startId: string,
  order: string[],
  incoming: Map<string, string[]>,
  reachable: ReadonlySet<string>,
): Map<string, Set<string>> {
  const dominators = new Map<string, Set<string>>();
  dominators.set(startId, new Set([startId]));
  for (const node of order) {
    if (node === startId) {
      continue;
    }
    const preds = (incoming.get(node) ?? []).filter((pred) => reachable.has(pred));
    if (preds.length === 0) {
      continue;
    }
    let intersection: Set<string> | null = null;
    for (const pred of preds) {
      const predDom = dominators.get(pred);
      if (predDom === undefined) {
        continue;
      }
      if (intersection === null) {
        intersection = new Set(predDom);
      } else {
        for (const candidate of intersection) {
          if (!predDom.has(candidate)) {
            intersection.delete(candidate);
          }
        }
      }
    }
    const dom = intersection ?? new Set<string>();
    dom.add(node);
    dominators.set(node, dom);
  }
  return dominators;
}

interface ContainerHandleWarning {
  handle: string;
  code: string;
  message: string;
}

function missingContainerHandleWarnings(
  node: Extract<WorkflowNode, { type: 'foreach' | 'loop' | 'parallel' }>,
): ContainerHandleWarning[] {
  const id = node.id;
  if (node.type === 'foreach') {
    const warnings: ContainerHandleWarning[] = [
      {
        handle: 'done',
        code: 'foreach_no_done',
        message: `foreach "${id}" has no "done" edge; non-empty item runs end the graph early`,
      },
      {
        handle: 'empty',
        code: 'foreach_no_empty',
        message: `foreach "${id}" has no "empty" edge; empty item lists end the graph early`,
      },
    ];
    if (node.errorMode === 'fail-fast') {
      warnings.push({
        handle: 'error',
        code: 'foreach_no_error',
        message: `foreach "${id}" has no "error" edge; fail-fast item failures fail the run instead of routing to an error handler`,
      });
    }
    return warnings;
  }
  if (node.type === 'loop') {
    return [
      {
        handle: 'done',
        code: 'loop_no_done',
        message: `loop "${id}" has no "done" edge; a satisfied loop condition ends the graph early`,
      },
      {
        handle: 'exhausted',
        code: 'loop_no_exhausted',
        message: `loop "${id}" has no "exhausted" edge; reaching maxIterations ends the graph early`,
      },
      {
        handle: 'error',
        code: 'loop_no_error',
        message: `loop "${id}" has no "error" edge; iteration failures fail the run instead of routing to an error handler`,
      },
    ];
  }
  const warnings: ContainerHandleWarning[] = [
    {
      handle: 'done',
      code: 'parallel_no_done',
      message: `parallel "${id}" has no "done" edge; successful branches end the graph early`,
    },
  ];
  if (node.errorMode === 'fail-fast') {
    warnings.push({
      handle: 'error',
      code: 'parallel_no_error',
      message: `parallel "${id}" has no "error" edge; fail-fast branch failures fail the run instead of routing to an error handler`,
    });
  }
  return warnings;
}

export function analyzeGraph(
  graph: WorkflowGraph,
  graphPath: IssuePath,
  ctx: GraphValidationContext,
): GraphAnalysis | null {
  const byId = new Map<string, { node: WorkflowNode; index: number }>();
  let startId: string | null = null;
  for (const [index, node] of graph.nodes.entries()) {
    byId.set(node.id, { node, index });
    if (node.type === 'start') {
      startId = node.id;
    }
  }
  if (startId === null) {
    return null;
  }
  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();
  const routeKeys = new Map<string, string>();
  for (const [index, edge] of graph.edges.entries()) {
    const list = outgoing.get(edge.from) ?? [];
    list.push(edge.to);
    outgoing.set(edge.from, list);
    const preds = incoming.get(edge.to) ?? [];
    preds.push(edge.from);
    incoming.set(edge.to, preds);
    const routeKey = `${edge.from}\u0000${edge.fromHandle}`;
    if (routeKeys.has(routeKey)) {
      addValidationIssue(ctx.issues, {
        path: [...graphPath, 'edges', index, 'fromHandle'],
        code: 'edge_ambiguous',
        message: `node "${edge.from}" handle "${edge.fromHandle}" has more than one outgoing edge`,
        nodeId: edge.from,
      });
    }
    routeKeys.set(routeKey, edge.id);
    if (edge.to === startId) {
      addValidationIssue(ctx.issues, {
        path: [...graphPath, 'edges', index, 'to'],
        code: 'start_has_incoming',
        message: `start node "${startId}" must not have incoming edges`,
        nodeId: startId,
      });
    }
  }
  const reachable = new Set<string>();
  const queue = [startId];
  while (queue.length > 0) {
    const current = queue.shift() as string;
    if (reachable.has(current)) {
      continue;
    }
    reachable.add(current);
    for (const next of outgoing.get(current) ?? []) {
      if (!reachable.has(next)) {
        queue.push(next);
      }
    }
  }
  for (const [index, node] of graph.nodes.entries()) {
    if (!reachable.has(node.id)) {
      addValidationIssue(ctx.issues, {
        path: [...graphPath, 'nodes', index],
        code: 'unreachable_node',
        message: `node "${node.id}" is not reachable from start node "${startId}"`,
        nodeId: node.id,
      });
    }
  }
  const cycle = findCycle(
    graph.nodes.map((node) => node.id),
    outgoing,
  );
  if (cycle !== null) {
    addValidationIssue(ctx.issues, {
      path: [...graphPath, 'edges'],
      code: 'graph_cycle',
      message: `graph cycle detected (${cycle.join(' -> ')}); repeated execution is only allowed via loop nodes`,
      nodeId: cycle[0],
    });
  }
  const order = topologicalOrder(
    graph.nodes.map((node) => node.id),
    outgoing,
    incoming,
    reachable,
  );
  const dominators = computeDominators(startId, order, incoming, reachable);
  for (const [index, node] of graph.nodes.entries()) {
    const isTerminal = node.type === 'end' || node.type === 'fail';
    if (isTerminal || !reachable.has(node.id)) {
      continue;
    }
    if ((outgoing.get(node.id) ?? []).length === 0) {
      addValidationIssue(ctx.issues, {
        path: [...graphPath, 'nodes', index],
        code: 'node_dead_end',
        message: `node "${node.id}" has no outgoing edge`,
        nodeId: node.id,
      });
    }
    if (
      node.type === 'branch' &&
      !graph.edges.some((e) => e.from === node.id && e.fromHandle === 'default')
    ) {
      addValidationIssue(ctx.issues, {
        path: [...graphPath, 'nodes', index],
        code: 'branch_no_default',
        severity: 'warning',
        message: `branch "${node.id}" has no default edge; unmatched cases fail with branch_no_match`,
        nodeId: node.id,
      });
    }
    if (
      (node.type === 'foreach' || node.type === 'loop' || node.type === 'parallel') &&
      (outgoing.get(node.id) ?? []).length > 0
    ) {
      const handles = new Set(
        graph.edges.filter((edge) => edge.from === node.id).map((edge) => edge.fromHandle),
      );
      for (const warning of missingContainerHandleWarnings(node)) {
        if (handles.has(warning.handle)) {
          continue;
        }
        addValidationIssue(ctx.issues, {
          path: [...graphPath, 'nodes', index],
          code: warning.code,
          severity: 'warning',
          message: warning.message,
          nodeId: node.id,
        });
      }
    }
  }
  return { reachable, order, dominators, outgoing, byId };
}

export function strictDominators(analysis: GraphAnalysis, nodeId: string): Set<string> {
  const dom = analysis.dominators.get(nodeId);
  const result = new Set<string>();
  if (dom === undefined) {
    return result;
  }
  for (const id of dom) {
    if (id !== nodeId) {
      result.add(id);
    }
  }
  return result;
}

/**
 * Graph nodes that execute on every successful path through the graph (they
 * dominate every reachable end node). Used for loop `until` conditions: only
 * these step outputs are guaranteed to exist for the just-completed iteration.
 */
export function stepsDominatingAllEnds(graph: WorkflowGraph): Set<string> {
  const startId = graph.nodes.find((node) => node.type === 'start')?.id;
  if (startId === undefined) {
    return new Set();
  }
  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();
  for (const node of graph.nodes) {
    outgoing.set(node.id, []);
    incoming.set(node.id, []);
  }
  for (const edge of graph.edges) {
    if (!outgoing.has(edge.from) || !incoming.has(edge.to)) {
      continue;
    }
    outgoing.get(edge.from)?.push(edge.to);
    incoming.get(edge.to)?.push(edge.from);
  }
  const reachable = new Set<string>();
  const queue = [startId];
  while (queue.length > 0) {
    const current = queue.shift() as string;
    if (reachable.has(current)) {
      continue;
    }
    reachable.add(current);
    for (const next of outgoing.get(current) ?? []) {
      if (!reachable.has(next)) {
        queue.push(next);
      }
    }
  }
  const order = topologicalOrder(
    graph.nodes.map((node) => node.id),
    outgoing,
    incoming,
    reachable,
  );
  const dominators = computeDominators(startId, order, incoming, reachable);
  const ends = graph.nodes
    .filter((node) => node.type === 'end' && reachable.has(node.id))
    .map((node) => node.id);
  if (ends.length === 0) {
    return new Set();
  }
  let guaranteed: Set<string> | undefined;
  for (const endId of ends) {
    const dom = dominators.get(endId) ?? new Set<string>();
    const strict = new Set([...dom].filter((id) => id !== endId));
    if (guaranteed === undefined) {
      guaranteed = strict;
      continue;
    }
    for (const candidate of guaranteed) {
      if (!strict.has(candidate)) {
        guaranteed.delete(candidate);
      }
    }
  }
  return guaranteed ?? new Set();
}

export function unionSets<T>(first: ReadonlySet<T>, second: ReadonlySet<T>): Set<T> {
  return new Set([...first, ...second]);
}
