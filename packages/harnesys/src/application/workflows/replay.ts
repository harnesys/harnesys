import type {
  WorkflowNode,
  WorkflowPathKey,
  WorkflowRunError,
  WorkflowStepStatus,
} from '@harnesys/contracts';
import type { CompiledWorkflowGraph, CompiledWorkflowPlan } from './compile.ts';
import { computeStepInputHash } from './hashing.ts';
import { isPathKeyWithin } from './paths.ts';

export interface ReplayStepRecord {
  pathKey: WorkflowPathKey;
  nodeId: string;
  status: WorkflowStepStatus;
  inputHash: string;
  output?: unknown;
  error?: WorkflowRunError | null;
  startedAt?: string | null;
  settledAt?: string | null;
  currentAttempt?: number;
}

export interface DecideStepReplayInput {
  existing?: ReplayStepRecord | null;
  pathKey: WorkflowPathKey;
  node: WorkflowNode;
  input?: unknown;
  inputHash?: string;
}

export type ReplayDecision =
  | { kind: 'reuse'; pathKey: WorkflowPathKey; output: unknown }
  | {
      kind: 'execute';
      pathKey: WorkflowPathKey;
      reason: 'new' | 'input-changed' | 'not-settled' | 'previous-failed' | 'previous-cancelled';
    }
  | {
      kind: 'await';
      pathKey: WorkflowPathKey;
      status: 'running' | 'waiting' | 'waiting_capacity';
    }
  | { kind: 'indeterminate'; pathKey: WorkflowPathKey; error: WorkflowRunError | null };

export function decideStepReplay(input: DecideStepReplayInput): ReplayDecision {
  const existing = input.existing;
  if (existing === undefined || existing === null) {
    return { kind: 'execute', pathKey: input.pathKey, reason: 'new' };
  }
  if (
    existing.status === 'running' ||
    existing.status === 'waiting' ||
    existing.status === 'waiting_capacity'
  ) {
    return { kind: 'await', pathKey: input.pathKey, status: existing.status };
  }
  if (existing.status === 'indeterminate') {
    return { kind: 'indeterminate', pathKey: input.pathKey, error: existing.error ?? null };
  }
  const hash = input.inputHash ?? computeStepInputHash({ node: input.node, input: input.input });
  const sameInput =
    existing.pathKey === input.pathKey &&
    existing.nodeId === input.node.id &&
    existing.inputHash === hash;
  if (existing.status === 'ok') {
    if (sameInput) {
      return { kind: 'reuse', pathKey: input.pathKey, output: existing.output };
    }
    return { kind: 'execute', pathKey: input.pathKey, reason: 'input-changed' };
  }
  if (existing.status === 'failed') {
    return {
      kind: 'execute',
      pathKey: input.pathKey,
      reason: sameInput ? 'previous-failed' : 'input-changed',
    };
  }
  if (existing.status === 'cancelled') {
    return {
      kind: 'execute',
      pathKey: input.pathKey,
      reason: sameInput ? 'previous-cancelled' : 'input-changed',
    };
  }
  return { kind: 'execute', pathKey: input.pathKey, reason: 'not-settled' };
}

function collectCompiledNodeIds(
  graph: CompiledWorkflowGraph,
  into: Set<string> = new Set(),
): Set<string> {
  for (const [id, compiled] of Object.entries(graph.nodes)) {
    into.add(id);
    if (compiled.body !== undefined) {
      collectCompiledNodeIds(compiled.body, into);
    }
    for (const branch of compiled.branches ?? []) {
      collectCompiledNodeIds(branch.graph, into);
    }
  }
  return into;
}

interface DownstreamIndex {
  normal: Map<string, Set<string>>;
  childToContainer: Map<string, Set<string>>;
  containerChildren: Map<string, Set<string>>;
}

function buildDownstreamIndex(plan: CompiledWorkflowPlan): DownstreamIndex {
  const normal = new Map<string, Set<string>>();
  const childToContainer = new Map<string, Set<string>>();
  const containerChildren = new Map<string, Set<string>>();
  const addEdge = (map: Map<string, Set<string>>, from: string, to: string): void => {
    const set = map.get(from) ?? new Set<string>();
    set.add(to);
    map.set(from, set);
  };
  const visit = (graph: CompiledWorkflowGraph): void => {
    for (const edge of graph.edges) {
      addEdge(normal, edge.from, edge.to);
    }
    for (const [id, compiled] of Object.entries(graph.nodes)) {
      if (compiled.body !== undefined) {
        visit(compiled.body);
        const children = collectCompiledNodeIds(compiled.body);
        containerChildren.set(id, children);
        for (const child of children) {
          addEdge(childToContainer, child, id);
        }
      }
      for (const branch of compiled.branches ?? []) {
        visit(branch.graph);
        const children = collectCompiledNodeIds(branch.graph);
        const existing = containerChildren.get(id) ?? new Set<string>();
        for (const child of children) {
          existing.add(child);
          addEdge(childToContainer, child, id);
        }
        containerChildren.set(id, existing);
      }
    }
  };
  visit(plan.graph);
  return { normal, childToContainer, containerChildren };
}

export function collectDownstreamNodeIds(
  plan: CompiledWorkflowPlan,
  changedNodeIds: Iterable<string>,
): Set<string> {
  const index = buildDownstreamIndex(plan);
  const affected = new Set<string>();
  const expanded = new Set<string>();
  const queue: Array<{ id: string; expandChildren: boolean }> = [];
  for (const id of changedNodeIds) {
    queue.push({ id, expandChildren: true });
  }
  while (queue.length > 0) {
    const current = queue.shift() as { id: string; expandChildren: boolean };
    affected.add(current.id);
    if (current.expandChildren && !expanded.has(current.id)) {
      expanded.add(current.id);
      for (const child of index.containerChildren.get(current.id) ?? []) {
        queue.push({ id: child, expandChildren: true });
      }
    }
    for (const next of index.normal.get(current.id) ?? []) {
      queue.push({ id: next, expandChildren: true });
    }
    for (const container of index.childToContainer.get(current.id) ?? []) {
      queue.push({ id: container, expandChildren: false });
    }
  }
  return affected;
}

export interface StepInvalidationInput {
  previousSteps: readonly ReplayStepRecord[];
  plan?: CompiledWorkflowPlan;
  changedNodeIds?: Iterable<string>;
  changedPathKeys?: readonly WorkflowPathKey[];
}

export interface StepInvalidationResult {
  invalidatedPathKeys: WorkflowPathKey[];
  reusablePathKeys: WorkflowPathKey[];
  reasons: Record<string, string>;
}

export function planStepInvalidation(input: StepInvalidationInput): StepInvalidationResult {
  const seedNodes = new Set(input.changedNodeIds ?? []);
  const affectedNodes =
    input.plan !== undefined ? collectDownstreamNodeIds(input.plan, seedNodes) : new Set(seedNodes);
  const changedPaths = input.changedPathKeys ?? [];
  const invalidatedPathKeys: WorkflowPathKey[] = [];
  const reusablePathKeys: WorkflowPathKey[] = [];
  const reasons: Record<string, string> = {};
  for (const step of input.previousSteps) {
    const pathChanged = changedPaths.some((changed) => isPathKeyWithin(changed, step.pathKey));
    if (pathChanged) {
      invalidatedPathKeys.push(step.pathKey);
      reasons[step.pathKey] = 'path-changed';
      continue;
    }
    if (affectedNodes.has(step.nodeId)) {
      invalidatedPathKeys.push(step.pathKey);
      reasons[step.pathKey] = 'node-changed';
      continue;
    }
    if (step.status === 'ok') {
      reusablePathKeys.push(step.pathKey);
    }
  }
  return { invalidatedPathKeys, reusablePathKeys, reasons };
}
