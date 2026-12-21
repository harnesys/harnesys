import type {
  WorkflowForeachNode,
  WorkflowGraph,
  WorkflowLoopNode,
  WorkflowNode,
  WorkflowNodeId,
  WorkflowParallelNode,
} from '@harnesys/contracts';
import type { WorkflowDrillCrumb, WorkflowDrillStep, WorkflowDrillTarget } from './graph-types';

export type WorkflowBodyContainerNode =
  | WorkflowParallelNode
  | WorkflowForeachNode
  | WorkflowLoopNode;

export function isWorkflowBodyContainer(node: WorkflowNode): node is WorkflowBodyContainerNode {
  return node.type === 'parallel' || node.type === 'foreach' || node.type === 'loop';
}

/** Containers render as a larger frame; subflow is container-like but has no inline body. */
export function isWorkflowContainer(node: WorkflowNode): boolean {
  return isWorkflowBodyContainer(node) || node.type === 'subflow';
}

export function workflowNodeLabel(node: WorkflowNode): string {
  return node.label ?? node.id;
}

export function workflowContainerChildCount(node: WorkflowNode): number {
  switch (node.type) {
    case 'parallel':
      return node.branches.reduce((total, branch) => total + branch.graph.nodes.length, 0);
    case 'foreach':
    case 'loop':
      return node.body.nodes.length;
    default:
      return 0;
  }
}

function subflowCountInGraph(graph: WorkflowGraph): number {
  let count = 0;
  for (const node of graph.nodes) {
    if (node.type === 'subflow') {
      count += 1;
    } else if (isWorkflowBodyContainer(node)) {
      count += workflowContainerSubflowCount(node);
    }
  }
  return count;
}

export function workflowContainerSubflowCount(node: WorkflowNode): number {
  switch (node.type) {
    case 'parallel':
      return node.branches.reduce((total, branch) => total + subflowCountInGraph(branch.graph), 0);
    case 'foreach':
    case 'loop':
      return subflowCountInGraph(node.body);
    default:
      return 0;
  }
}

export function workflowContainerSummary(node: WorkflowNode): string {
  switch (node.type) {
    case 'parallel':
      return `${node.branches.length} ${node.branches.length === 1 ? 'branch' : 'branches'}`;
    case 'foreach':
      return `body: ${node.body.nodes.length} ${node.body.nodes.length === 1 ? 'node' : 'nodes'}`;
    case 'loop':
      return `body: ${node.body.nodes.length} ${node.body.nodes.length === 1 ? 'node' : 'nodes'}`;
    case 'subflow':
      return 'subflow';
    default:
      return '';
  }
}

export function drillPathKey(path: readonly WorkflowDrillStep[]): string {
  return path
    .map((step) => (step.branchId === undefined ? step.nodeId : `${step.nodeId}@${step.branchId}`))
    .join('/');
}

export function drillTargetsForNode(node: WorkflowNode): WorkflowDrillTarget[] {
  if (node.type === 'parallel') {
    return node.branches.map((branch) => ({
      step: { nodeId: node.id, branchId: branch.id },
      label: `${workflowNodeLabel(node)} / ${branch.label ?? branch.id}`,
      childCount: branch.graph.nodes.length,
    }));
  }
  if (node.type === 'foreach' || node.type === 'loop') {
    return [
      {
        step: { nodeId: node.id },
        label: workflowNodeLabel(node),
        childCount: node.body.nodes.length,
      },
    ];
  }
  return [];
}

export function findWorkflowNode(
  graph: WorkflowGraph,
  nodeId: WorkflowNodeId,
): WorkflowNode | null {
  return graph.nodes.find((node) => node.id === nodeId) ?? null;
}

export function drillIntoContainer(
  graph: WorkflowGraph,
  nodeId: WorkflowNodeId,
  branchId?: WorkflowNodeId,
): { step: WorkflowDrillStep; graph: WorkflowGraph; label: string } | null {
  const node = findWorkflowNode(graph, nodeId);
  if (node === null) {
    return null;
  }
  const target = drillTargetsForNode(node).find(
    (entry) =>
      entry.step.nodeId === nodeId &&
      (entry.step.branchId ?? undefined) === (branchId ?? undefined),
  );
  if (target === undefined) {
    return null;
  }
  if (node.type === 'parallel') {
    const branch = node.branches.find((entry) => entry.id === target.step.branchId);
    if (branch === undefined) {
      return null;
    }
    return { step: target.step, graph: branch.graph, label: target.label };
  }
  if (node.type === 'foreach' || node.type === 'loop') {
    return { step: target.step, graph: node.body, label: target.label };
  }
  return null;
}

export function graphAtDrillPath(
  root: WorkflowGraph,
  path: readonly WorkflowDrillStep[],
): WorkflowGraph | null {
  let graph = root;
  for (const step of path) {
    const next = drillIntoContainer(graph, step.nodeId, step.branchId);
    if (next === null) {
      return null;
    }
    graph = next.graph;
  }
  return graph;
}

export function drillBreadcrumbs(
  root: WorkflowGraph,
  path: readonly WorkflowDrillStep[],
  rootLabel = 'Root',
): WorkflowDrillCrumb[] {
  const crumbs: WorkflowDrillCrumb[] = [{ key: 'root', label: rootLabel, path: [] }];
  let graph = root;
  const walked: WorkflowDrillStep[] = [];
  for (const step of path) {
    const next = drillIntoContainer(graph, step.nodeId, step.branchId);
    if (next === null) {
      break;
    }
    walked.push(step);
    crumbs.push({
      key: drillPathKey(walked),
      label: next.label,
      path: [...walked],
    });
    graph = next.graph;
  }
  return crumbs;
}
