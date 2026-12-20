import type { WorkflowEdge, WorkflowHandle, WorkflowNode } from '@harnesys/contracts';

export type WorkflowHandleKind = 'out' | 'error' | 'branch';
export type WorkflowHandleTone = 'default' | 'error' | 'branch';

export interface WorkflowHandleSpec {
  id: WorkflowHandle;
  label: string;
  kind: WorkflowHandleKind;
  tone: WorkflowHandleTone;
}

function outHandle(id: WorkflowHandle, label: string): WorkflowHandleSpec {
  return { id, label, kind: 'out', tone: 'default' };
}

function errorHandle(): WorkflowHandleSpec {
  return { id: 'error', label: 'error', kind: 'error', tone: 'error' };
}

function branchHandle(id: WorkflowHandle, label: string): WorkflowHandleSpec {
  return { id, label, kind: 'branch', tone: 'branch' };
}

/** Ports exposed by a node, matching the contract runtime mapping exactly. */
export function workflowNodeHandles(node: WorkflowNode): WorkflowHandleSpec[] {
  switch (node.type) {
    case 'start':
      return [outHandle('out', 'out')];
    case 'end':
      return [];
    case 'branch':
      return [
        ...node.cases.map((entry) => branchHandle(`case:${entry.id}`, entry.label ?? entry.id)),
        branchHandle('default', node.default?.label ?? 'default'),
      ];
    case 'foreach':
      return [outHandle('done', 'done'), outHandle('empty', 'empty'), errorHandle()];
    case 'loop':
      return [outHandle('done', 'done'), outHandle('exhausted', 'exhausted'), errorHandle()];
    case 'parallel':
      return [outHandle('done', 'done'), errorHandle()];
    default:
      return [outHandle('out', 'out'), errorHandle()];
  }
}

export function workflowNodeHandleIds(node: WorkflowNode): WorkflowHandle[] {
  return workflowNodeHandles(node).map((handle) => handle.id);
}

export function workflowNodeHasHandle(node: WorkflowNode, handle: WorkflowHandle): boolean {
  return workflowNodeHandleIds(node).includes(handle);
}

export function workflowHandleTone(
  node: WorkflowNode | undefined,
  handle: WorkflowHandle,
): WorkflowHandleTone {
  if (handle === 'error') {
    return 'error';
  }
  if (handle === 'default' || handle.startsWith('case:')) {
    return 'branch';
  }
  if (node === undefined) {
    return 'default';
  }
  const spec = workflowNodeHandles(node).find((entry) => entry.id === handle);
  return spec?.tone ?? 'default';
}

export function isErrorWorkflowHandle(handle: WorkflowHandle): boolean {
  return handle === 'error';
}

export function workflowEdgeLabel(edge: WorkflowEdge, sourceNode?: WorkflowNode): string {
  if (edge.label !== undefined && edge.label.length > 0) {
    return edge.label;
  }
  if (sourceNode !== undefined) {
    const spec = workflowNodeHandles(sourceNode).find((entry) => entry.id === edge.fromHandle);
    if (spec !== undefined) {
      return spec.label;
    }
  }
  if (edge.fromHandle.startsWith('case:')) {
    return edge.fromHandle.slice('case:'.length);
  }
  return edge.fromHandle;
}
