import type { WorkflowGraph, WorkflowNode } from '@harnesys/contracts';
import { drillTargetsForNode, findWorkflowNode } from '../../common/model/graph-drill';
import type { WorkflowDrillStep } from '../../common/model/graph-types';

export type RunRovingKey = 'ArrowDown' | 'ArrowUp' | 'ArrowRight' | 'ArrowLeft' | 'Home' | 'End';

export interface RunDrillEnterResult {
  entry: WorkflowDrillStep;
  path: WorkflowDrillStep[];
  graph: WorkflowGraph;
}

export function moveRovingIndex(current: number, key: RunRovingKey, count: number): number {
  if (count <= 0) {
    return -1;
  }
  if (key === 'Home') {
    return 0;
  }
  if (key === 'End') {
    return count - 1;
  }
  const forward = key === 'ArrowDown' || key === 'ArrowRight';
  if (current < 0 || current >= count) {
    return forward ? 0 : count - 1;
  }
  if (forward) {
    return (current + 1) % count;
  }
  return (current - 1 + count) % count;
}

export function moveRovingNodeId(
  currentId: string | null,
  key: RunRovingKey,
  nodeIds: readonly string[],
): string | null {
  if (nodeIds.length === 0) {
    return null;
  }
  const currentIndex = currentId === null ? -1 : nodeIds.indexOf(currentId);
  const nextIndex = moveRovingIndex(currentIndex, key, nodeIds.length);
  return nextIndex >= 0 ? (nodeIds[nextIndex] ?? null) : null;
}

function resolveCurrentGraph(
  rootGraph: WorkflowGraph,
  path: readonly WorkflowDrillStep[],
): WorkflowGraph | null {
  let graph = rootGraph;
  for (const step of path) {
    const node = findWorkflowNode(graph, step.nodeId);
    if (node === null) {
      return null;
    }
    if (node.type === 'parallel') {
      const branch = node.branches.find((entry) => entry.id === step.branchId);
      if (branch === undefined) {
        return null;
      }
      graph = branch.graph;
      continue;
    }
    if (node.type === 'foreach' || node.type === 'loop') {
      graph = node.body;
      continue;
    }
    return null;
  }
  return graph;
}

/** Enter drills into the first child target of a container node. */
export function enterDrillAtNode(
  rootGraph: WorkflowGraph,
  path: readonly WorkflowDrillStep[],
  nodeId: string,
): RunDrillEnterResult | null {
  const graph = resolveCurrentGraph(rootGraph, path);
  if (graph === null) {
    return null;
  }
  const node = findWorkflowNode(graph, nodeId);
  if (node === null) {
    return null;
  }
  const target = drillTargetsForNode(node)[0];
  if (target === undefined) {
    return null;
  }
  const nextPath = [...path, target.step];
  const nextGraph = resolveCurrentGraph(rootGraph, nextPath);
  if (nextGraph === null) {
    return null;
  }
  return { entry: target.step, path: nextPath, graph: nextGraph };
}

/** Enter on a parallel container without a branch enters its first branch. */
export function enterDrillTarget(
  rootGraph: WorkflowGraph,
  path: readonly WorkflowDrillStep[],
  node: WorkflowNode,
): WorkflowDrillStep[] | null {
  const target = drillTargetsForNode(node)[0];
  if (target === undefined) {
    return null;
  }
  const nextPath = [...path, target.step];
  return resolveCurrentGraph(rootGraph, nextPath) === null ? null : nextPath;
}

export function exitDrill(path: readonly WorkflowDrillStep[]): WorkflowDrillStep[] {
  return path.length === 0 ? [] : path.slice(0, -1);
}

export function selectItemIndex(
  itemIndexes: Readonly<Record<string, number>>,
  crumbKey: string,
  nextIndex: number | null,
): Record<string, number> {
  const next = { ...itemIndexes };
  if (nextIndex === null || !Number.isInteger(nextIndex) || nextIndex < 0) {
    delete next[crumbKey];
    return next;
  }
  next[crumbKey] = nextIndex;
  return next;
}

export function clampItemIndex(index: number, total: number): number | null {
  if (total <= 0) {
    return null;
  }
  if (!Number.isInteger(index)) {
    return 0;
  }
  return Math.min(total - 1, Math.max(0, index));
}

export function pathAfterExitingDrill(path: readonly WorkflowDrillStep[]): {
  path: WorkflowDrillStep[];
  focusedNodeId: string | null;
} {
  const last = path[path.length - 1];
  return { path: exitDrill(path), focusedNodeId: last?.nodeId ?? null };
}

export function firstNodeIdOfGraph(graph: WorkflowGraph): string | null {
  return graph.nodes[0]?.id ?? null;
}
