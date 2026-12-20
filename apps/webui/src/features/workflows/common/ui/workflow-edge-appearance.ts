import type { WorkflowEdgeData } from '../model/graph-types';

export function workflowEdgeStroke(data: WorkflowEdgeData | undefined, selected?: boolean): string {
  if (selected === true) {
    return 'var(--sidebar-ring)';
  }
  if (data?.active === true) {
    return 'var(--live)';
  }
  if (data?.status === 'failed' || data?.status === 'indeterminate') {
    return 'var(--destructive)';
  }
  if (data?.status === 'ok') {
    return 'var(--status-ok)';
  }
  if (data?.tone === 'error') {
    return 'var(--destructive)';
  }
  if (data?.tone === 'branch') {
    return 'var(--sidebar-ring)';
  }
  return 'var(--muted-foreground)';
}

export function workflowEdgeStrokeWidth(
  data: WorkflowEdgeData | undefined,
  selected?: boolean,
): number {
  if (selected === true || data?.active === true) {
    return 2.2;
  }
  if (data?.status === 'failed' || data?.status === 'indeterminate' || data?.status === 'ok') {
    return 1.9;
  }
  return 1.4;
}

export function workflowEdgeDasharray(
  data: WorkflowEdgeData | undefined,
  selected?: boolean,
): string | undefined {
  if (data?.active === true) {
    return '7 5';
  }
  if (data?.tone === 'error') {
    return '5 4';
  }
  if (selected === true) {
    return undefined;
  }
  return undefined;
}
