import type { WorkflowGraph } from '@harnesys/contracts';
import type {
  WorkflowInlineSubflowAvailability,
  WorkflowSubflowCatalog,
  WorkflowSubflowSource,
} from './inline-subflow-types';

export function workflowInlinePathKey(path: readonly string[], id: string): string {
  return path.length === 0 ? id : `${path.join('/')}/${id}`;
}

export function workflowInlineNodeId(path: readonly string[], nodeId: string): string {
  return workflowInlinePathKey(path, nodeId);
}

export function workflowInlineSourceKey(workflowId: string, versionId?: string): string {
  return versionId === undefined ? workflowId : `${workflowId}:${versionId}`;
}

export function resolveWorkflowSubflowSource(
  catalog: WorkflowSubflowCatalog | undefined,
  workflowId: string,
  versionId?: string,
): WorkflowSubflowSource | undefined {
  if (catalog === undefined) {
    return undefined;
  }
  if (versionId !== undefined) {
    const exact = catalog[workflowInlineSourceKey(workflowId, versionId)];
    if (exact !== undefined) {
      return exact;
    }
  }
  return catalog[workflowId];
}

export function workflowSubflowAvailabilityOf(
  source: WorkflowSubflowSource | undefined,
): Exclude<WorkflowInlineSubflowAvailability, 'cycle' | 'depth-limit'> {
  if (source?.availability !== undefined) {
    return source.availability;
  }
  return source?.spec ? 'available' : 'missing';
}

export function countWorkflowGraphNodes(graph: WorkflowGraph): number {
  return graph.nodes.length;
}

export function subflowUnavailableMessage(
  availability: WorkflowInlineSubflowAvailability,
  name: string | undefined,
  maxDepth: number,
): string {
  switch (availability) {
    case 'cycle':
      return `Recursive subflow reference (${name ?? 'workflow'})`;
    case 'depth-limit':
      return `Subflow nesting limit (${maxDepth}) reached`;
    case 'draft':
      return `"${name ?? 'Subflow'}" has only a draft version; publish it to preview inline`;
    case 'unpublished':
      return `"${name ?? 'Subflow'}" has no published version`;
    case 'missing':
      return 'Referenced workflow is not available';
    case 'available':
      return '';
  }
}
