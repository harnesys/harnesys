import type { WorkflowGraph, WorkflowNode } from '@harnesys/contracts';

export function collectWorkflowNodes(
  graph: WorkflowGraph,
  into: WorkflowNode[] = [],
): WorkflowNode[] {
  for (const node of graph.nodes) {
    into.push(node);
    collectNodeChildren(node, into);
  }
  return into;
}

function collectNodeChildren(node: WorkflowNode, into: WorkflowNode[]): void {
  if (node.type === 'parallel') {
    for (const branch of node.branches) {
      collectWorkflowNodes(branch.graph, into);
    }
    return;
  }
  if (node.type === 'foreach' || node.type === 'loop') {
    collectWorkflowNodes(node.body, into);
  }
}
