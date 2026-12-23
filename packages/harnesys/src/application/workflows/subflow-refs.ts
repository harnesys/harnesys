import type { WorkflowGraph, WorkflowSpec } from '@harnesys/contracts';

export interface LocatedWorkflowSubflowRef {
  nodeId: string;
  workflowId: string;
  versionId?: string;
  /** JSON-style path of the subflow node, e.g. `["graph", "nodes", 2]`. */
  nodePath: Array<string | number>;
}

function collectFromGraph(
  graph: WorkflowGraph,
  graphPath: Array<string | number>,
  into: LocatedWorkflowSubflowRef[],
): void {
  for (const [index, node] of graph.nodes.entries()) {
    const nodePath = [...graphPath, 'nodes', index];
    if (node.type === 'subflow') {
      into.push({
        nodeId: node.id,
        workflowId: node.workflowId,
        ...(node.versionId === undefined ? {} : { versionId: node.versionId }),
        nodePath,
      });
      continue;
    }
    if (node.type === 'parallel') {
      for (const [branchIndex, branch] of node.branches.entries()) {
        collectFromGraph(branch.graph, [...nodePath, 'branches', branchIndex, 'graph'], into);
      }
      continue;
    }
    if (node.type === 'foreach' || node.type === 'loop') {
      collectFromGraph(node.body, [...nodePath, 'body'], into);
    }
  }
}

export function collectWorkflowSubflowRefsWithPaths(
  spec: Pick<WorkflowSpec, 'graph'>,
): LocatedWorkflowSubflowRef[] {
  const refs: LocatedWorkflowSubflowRef[] = [];
  collectFromGraph(spec.graph, ['graph'], refs);
  return refs;
}
