import type { WorkflowGraph, WorkflowSpec } from '@harnesys/contracts';
import {
  resolveWorkflowSubflowSource,
  type WorkflowSubflowCatalog,
} from '@/features/workflows/common';

export function resolveWorkflowInlineSpec(input: {
  spec: WorkflowSpec;
  graph: WorkflowGraph;
  catalog?: WorkflowSubflowCatalog;
  path: readonly string[];
}): WorkflowSpec | null {
  if (input.path.length === 0) {
    return input.spec;
  }
  let spec = input.spec;
  let graph = input.graph;
  let index = 0;
  while (index < input.path.length) {
    const nodeId = input.path[index];
    if (nodeId === undefined) {
      return null;
    }
    const node = graph.nodes.find((entry) => entry.id === nodeId);
    if (node === undefined) {
      return null;
    }
    if (node.type === 'subflow') {
      const source = resolveWorkflowSubflowSource(input.catalog, node.workflowId, node.versionId);
      const nextSpec = source?.spec;
      if (nextSpec === null || nextSpec === undefined) {
        return null;
      }
      spec = nextSpec;
      graph = nextSpec.graph;
      index += 1;
      continue;
    }
    if (node.type === 'loop' || node.type === 'foreach') {
      graph = node.body;
      index += 1;
      continue;
    }
    if (node.type === 'parallel') {
      const branchId = input.path[index + 1];
      const branch = node.branches.find((entry) => entry.id === branchId);
      if (branch === undefined) {
        return null;
      }
      graph = branch.graph;
      index += 2;
      continue;
    }
    return null;
  }
  return spec;
}
