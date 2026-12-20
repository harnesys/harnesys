import type { WorkflowTreeNode } from '@/features/workflows/library';

export interface WorkflowTreeRowExpansion {
  hasChildren: boolean;
  expanded: boolean;
  showChildren: boolean;
}

export function workflowTreeRowExpansion(
  node: Pick<WorkflowTreeNode, 'key' | 'children'>,
  collapsedKeys: readonly string[],
  searchActive: boolean,
): WorkflowTreeRowExpansion {
  const hasChildren = node.children.length > 0;
  if (!hasChildren) {
    return { hasChildren: false, expanded: false, showChildren: false };
  }
  const expanded = searchActive || !collapsedKeys.includes(node.key);
  return { hasChildren: true, expanded, showChildren: expanded };
}

export function workflowSubflowBadgeCount(
  node: Pick<WorkflowTreeNode, 'subflowCount' | 'children'>,
): number {
  return node.children.length > 0 ? node.children.length : node.subflowCount;
}

export function workflowRowTestId(node: WorkflowTreeNode): string {
  if (node.definition !== null) {
    return `workflow-row-${node.definition.id}`;
  }
  return `workflow-row-missing-${node.definitionId}`;
}
