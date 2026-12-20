import {
  WORKFLOW_NODE_TYPES,
  type WorkflowForeachNode,
  type WorkflowGraph,
  type WorkflowLoopNode,
  type WorkflowNode,
  type WorkflowNodeType,
  type WorkflowParallelNode,
  type WorkflowSpec,
  type WorkflowStep,
} from '@harnesys/contracts';
import {
  findWorkflowNode,
  graphAtDrillPath,
  isWorkflowBodyContainer,
} from '../../common/model/graph-drill';
import type { WorkflowDrillStep } from '../../common/model/graph-types';

export type RunPathSegmentKind = 'node' | 'branch' | 'unknown';

export interface RunPathSegment {
  raw: string;
  kind: RunPathSegmentKind;
  nodeType?: WorkflowNodeType;
  nodeId?: string;
  branchId?: string;
  index?: number;
}

export interface RunContainerScope {
  kind: 'foreach' | 'loop';
  nodeId: string;
  path: string;
  selectedIndex: number | null;
}

export interface RunGraphScope {
  graph: WorkflowGraph;
  /** Exact path prefix used for child node path keys at this level. */
  pathPrefix: string;
  /** Set when viewing a foreach/loop body aggregated across all items. */
  aggregateBase: string | null;
  /** Deepest foreach/loop container reached by the drill path, when any. */
  container: RunContainerScope | null;
}

export interface RunNodeInstance {
  itemIndex: number | null;
  pathKey: string;
  step: WorkflowStep | null;
}

const NODE_TYPE_SET: ReadonlySet<string> = new Set(WORKFLOW_NODE_TYPES);

function isWorkflowNodeType(value: string): value is WorkflowNodeType {
  return NODE_TYPE_SET.has(value);
}

function parseIndex(text: string | undefined): number | undefined {
  if (text === undefined) {
    return undefined;
  }
  const parsed = Number.parseInt(text, 10);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : undefined;
}

function parsePathSegment(raw: string): RunPathSegment {
  if (raw.startsWith('branch:')) {
    const branchId = raw.slice('branch:'.length);
    return branchId.length > 0 ? { raw, kind: 'branch', branchId } : { raw, kind: 'unknown' };
  }
  const match = /^([a-zA-Z]+):([a-z0-9][a-z0-9_-]*)(?:\[(\d+)\])?$/.exec(raw);
  if (match === null) {
    return { raw, kind: 'unknown' };
  }
  const nodeType = match[1] ?? '';
  const nodeId = match[2] ?? '';
  if (!isWorkflowNodeType(nodeType) || nodeId.length === 0) {
    return { raw, kind: 'unknown' };
  }
  const index = parseIndex(match[3]);
  return index === undefined
    ? { raw, kind: 'node', nodeType, nodeId }
    : { raw, kind: 'node', nodeType, nodeId, index };
}

/** Parses `root/<type>:<id>[<index>]/branch:<id>/...` path keys into segments. */
export function parseRunPathKey(pathKey: string): RunPathSegment[] {
  const parts = pathKey.split('/').filter((part) => part.length > 0);
  if (parts[0] === 'root') {
    parts.shift();
  }
  return parts.map(parsePathSegment);
}

export function runNodeSegment(node: Pick<WorkflowNode, 'type' | 'id'>): string {
  return `${node.type}:${node.id}`;
}

export function runNodeStepPath(basePath: string, node: Pick<WorkflowNode, 'type' | 'id'>): string {
  return `${basePath}/${runNodeSegment(node)}`;
}

export function runPathDepth(pathKey: string): number {
  if (pathKey === 'root') {
    return 0;
  }
  return pathKey.split('/').filter((part) => part.length > 0).length;
}

/** Mirrors CORE `isPathKeyWithin` semantics for item indices and nested paths. */
export function isRunPathWithin(ancestor: string, candidate: string): boolean {
  if (ancestor === candidate) {
    return true;
  }
  if (ancestor === 'root') {
    return candidate.startsWith('root/');
  }
  return candidate.startsWith(`${ancestor}/`) || candidate.startsWith(`${ancestor}[`);
}

export function isRunPathDescendant(ancestor: string, candidate: string): boolean {
  return candidate !== ancestor && isRunPathWithin(ancestor, candidate);
}

function drillCrumbKey(path: readonly WorkflowDrillStep[]): string {
  return path
    .map((step) => (step.branchId === undefined ? step.nodeId : `${step.nodeId}@${step.branchId}`))
    .join('/');
}

function resolveContainerStep(
  prefix: string,
  node: WorkflowForeachNode | WorkflowLoopNode,
  crumbKey: string,
  itemIndexes: Readonly<Record<string, number>>,
): {
  graph: WorkflowGraph;
  prefix: string;
  aggregateBase: string | null;
  container: RunContainerScope;
} {
  const base = `${prefix}/${node.type}:${node.id}`;
  const selected = itemIndexes[crumbKey];
  const selectedIndex =
    selected !== undefined && Number.isInteger(selected) && selected >= 0 ? selected : null;
  return {
    graph: node.body,
    prefix: selectedIndex === null ? base : `${base}[${selectedIndex}]`,
    aggregateBase: selectedIndex === null ? base : null,
    container: {
      kind: node.type,
      nodeId: node.id,
      path: base,
      selectedIndex,
    },
  };
}

function resolveParallelStep(
  prefix: string,
  node: WorkflowParallelNode,
  branchId: string | undefined,
): RunGraphScope | null {
  if (branchId === undefined) {
    return null;
  }
  const branch = node.branches.find((entry) => entry.id === branchId);
  if (branch === undefined) {
    return null;
  }
  return {
    graph: branch.graph,
    pathPrefix: `${prefix}/parallel:${node.id}/branch:${branchId}`,
    aggregateBase: null,
    container: null,
  };
}

/**
 * Resolves the visible graph and live-step path prefix for a drill path.
 * `itemIndexes` is keyed by `drillPathKey(path.slice(0, depth))`, so nested
 * foreach/loop containers can independently select an item.
 */
export function resolveRunGraphScope(
  rootGraph: WorkflowGraph,
  drillPath: readonly WorkflowDrillStep[],
  itemIndexes: Readonly<Record<string, number>> = {},
): RunGraphScope | null {
  let graph = rootGraph;
  let prefix = 'root';
  let aggregateBase: string | null = null;
  let container: RunContainerScope | null = null;
  for (let index = 0; index < drillPath.length; index += 1) {
    const step = drillPath[index];
    if (step === undefined) {
      break;
    }
    const node = findWorkflowNode(graph, step.nodeId);
    if (node === null) {
      return null;
    }
    const crumbKey = drillCrumbKey(drillPath.slice(0, index + 1));
    if (node.type === 'parallel') {
      const next = resolveParallelStep(prefix, node, step.branchId);
      if (next === null) {
        return null;
      }
      graph = next.graph;
      prefix = next.pathPrefix;
      aggregateBase = null;
      container = null;
      continue;
    }
    if (node.type === 'foreach' || node.type === 'loop') {
      const next = resolveContainerStep(prefix, node, crumbKey, itemIndexes);
      graph = next.graph;
      prefix = next.prefix;
      aggregateBase = next.aggregateBase;
      container = next.container;
      continue;
    }
    return null;
  }
  return { graph, pathPrefix: prefix, aggregateBase, container };
}

export function currentGraphAtDrillPath(
  rootGraph: WorkflowGraph,
  drillPath: readonly WorkflowDrillStep[],
): WorkflowGraph | null {
  return graphAtDrillPath(rootGraph, drillPath);
}

export function isDrillableWorkflowNode(node: WorkflowNode): boolean {
  return isWorkflowBodyContainer(node);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stepIndexByPath(steps: readonly WorkflowStep[]): Map<string, WorkflowStep> {
  const map = new Map<string, WorkflowStep>();
  for (const step of steps) {
    map.set(step.pathKey, step);
  }
  return map;
}

function collectAggregateInstances(
  steps: readonly WorkflowStep[],
  aggregateBase: string,
  segment: string,
): RunNodeInstance[] {
  const byPath = stepIndexByPath(steps);
  const pattern = new RegExp(
    `^${escapeRegExp(aggregateBase)}\\[(\\d+)\\]/${escapeRegExp(segment)}$`,
  );
  const instances: RunNodeInstance[] = [];
  for (const step of steps) {
    const match = pattern.exec(step.pathKey);
    if (match === null) {
      continue;
    }
    const itemIndex = parseIndex(match[1]);
    if (itemIndex === undefined) {
      continue;
    }
    instances.push({ itemIndex, pathKey: step.pathKey, step: byPath.get(step.pathKey) ?? step });
  }
  instances.sort((left, right) => (left.itemIndex ?? 0) - (right.itemIndex ?? 0));
  return instances;
}

/** Finds the live step instance(s) for a node in the current graph scope. */
export function collectRunNodeInstances(
  steps: readonly WorkflowStep[],
  scope: RunGraphScope,
  node: WorkflowNode,
): RunNodeInstance[] {
  const segment = runNodeSegment(node);
  if (scope.aggregateBase !== null) {
    return collectAggregateInstances(steps, scope.aggregateBase, segment);
  }
  const pathKey = `${scope.pathPrefix}/${segment}`;
  const step = steps.find((candidate) => candidate.pathKey === pathKey) ?? null;
  return [{ itemIndex: null, pathKey, step }];
}

/** Container node path(s) for a foreach/loop node in the current scope. */
export function collectContainerPaths(
  steps: readonly WorkflowStep[],
  scope: RunGraphScope,
  node: WorkflowForeachNode | WorkflowLoopNode,
): string[] {
  const instances = collectRunNodeInstances(steps, scope, node);
  const paths = instances.map((instance) => instance.pathKey);
  if (paths.length > 0) {
    return paths;
  }
  const segment = runNodeSegment(node);
  if (scope.aggregateBase !== null) {
    return [];
  }
  return [`${scope.pathPrefix}/${segment}`];
}

export function specGraphOf(spec: WorkflowSpec): WorkflowGraph {
  return spec.graph;
}

export function describeNodeScope(scope: RunGraphScope): string {
  if (scope.container === null) {
    return scope.pathPrefix === 'root' ? 'root' : scope.pathPrefix;
  }
  const suffix = scope.container.selectedIndex === null ? '' : `[${scope.container.selectedIndex}]`;
  return `${scope.container.path}${suffix}`;
}
