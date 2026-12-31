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
  for (const nodeId of input.path) {
    const node = graph.nodes.find((entry) => entry.id === nodeId);
    if (node === undefined || node.type !== 'subflow') {
      return null;
    }
    const source = resolveWorkflowSubflowSource(input.catalog, node.workflowId, node.versionId);
    const nextSpec = source?.spec;
    if (nextSpec === null || nextSpec === undefined) {
      return null;
    }
    spec = nextSpec;
    graph = nextSpec.graph;
  }
  return spec;
}
