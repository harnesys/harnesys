import type { WorkflowDefinition, WorkflowRun } from '@harnesys/contracts';
import {
  filterWorkflowDefinitions,
  filterWorkflowRuns,
  type WorkflowTreeNode,
} from '@/features/workflows/library';
import { isSearchableQuery } from '@/shared/lib/searchable-query';

export function isWorkflowDefinitionArchived(
  definition: Pick<WorkflowDefinition, 'status' | 'archivedAt'>,
): boolean {
  return definition.status === 'archived' || (definition.archivedAt ?? null) !== null;
}

export function isWorkflowRunArchived(run: Pick<WorkflowRun, 'archivedAt'>): boolean {
  return (run.archivedAt ?? null) !== null;
}

export interface WorkflowTreeRowExpansion {
  hasChildren: boolean;
  expanded: boolean;
  showChildren: boolean;
}

export interface WorkflowRunsRowExpansion {
  hasRuns: boolean;
  expanded: boolean;
  showRuns: boolean;
}

export interface WorkflowSidebarView {
  tree: WorkflowTreeNode[];
  runsByNodeKey: ReadonlyMap<string, WorkflowRun[]>;
  runsByDefinition: ReadonlyMap<string, WorkflowRun[]>;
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

export function workflowRunsRowExpansion(
  runs: readonly WorkflowRun[],
  collapsedKeys: readonly string[],
  key: string,
  searchActive: boolean,
): WorkflowRunsRowExpansion {
  const hasRuns = runs.length > 0;
  if (!hasRuns) {
    return { hasRuns: false, expanded: false, showRuns: false };
  }
  const expanded = searchActive || !collapsedKeys.includes(key);
  return { hasRuns: true, expanded, showRuns: expanded };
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

export function workflowRunRowTestId(
  node: Pick<WorkflowTreeNode, 'key' | 'definitionId'>,
  runId: string,
): string {
  return node.key === node.definitionId
    ? `workflow-run-row-${runId}`
    : `workflow-run-row-${node.key}-${runId}`;
}

export function groupWorkflowRunsByDefinition(
  runs: readonly WorkflowRun[],
): Map<string, WorkflowRun[]> {
  const grouped = new Map<string, WorkflowRun[]>();
  for (const run of runs) {
    const list = grouped.get(run.definitionId);
    if (list === undefined) {
      grouped.set(run.definitionId, [run]);
    } else {
      list.push(run);
    }
  }
  return grouped;
}

/**
 * Builds the sidebar view by attaching runs to every tree occurrence of their
 * workflow. Subflow runs appear under their own nested occurrence; a shared
 * subflow shows its runs under each occurrence. Cycle markers keep no runs.
 * Search matches workflow metadata and runs while retaining ancestor paths.
 */
export function buildWorkflowSidebarView(
  fullTree: readonly WorkflowTreeNode[],
  runs: readonly WorkflowRun[],
  query: string,
  options: { includeArchived?: boolean } = {},
): WorkflowSidebarView {
  const runsByDefinition = groupWorkflowRunsByDefinition(runs);
  const runsByNodeKey = new Map<string, WorkflowRun[]>();
  const searchActive = isSearchableQuery(query);
  if (!searchActive) {
    const registerSubtree = (node: WorkflowTreeNode): void => {
      runsByNodeKey.set(
        node.key,
        node.cycle ? [] : (runsByDefinition.get(node.definitionId) ?? []),
      );
      for (const child of node.children) {
        registerSubtree(child);
      }
    };
    for (const node of fullTree) {
      registerSubtree(node);
    }
    return { tree: [...fullTree], runsByNodeKey, runsByDefinition };
  }
  const needle = query.trim().toLowerCase();
  const matchingRunsByDefinition = groupWorkflowRunsByDefinition(
    filterWorkflowRuns(runs, { query }),
  );
  const definitionMatches = (node: WorkflowTreeNode): boolean => {
    if (node.definition === null) {
      return (
        node.label.toLowerCase().includes(needle) ||
        node.definitionId.toLowerCase().includes(needle)
      );
    }
    return filterWorkflowDefinitions([node.definition], query, undefined, options).length > 0;
  };
  const visit = (node: WorkflowTreeNode): WorkflowTreeNode | null => {
    if (definitionMatches(node)) {
      const registerSubtree = (current: WorkflowTreeNode): void => {
        runsByNodeKey.set(
          current.key,
          current.cycle ? [] : (runsByDefinition.get(current.definitionId) ?? []),
        );
        for (const child of current.children) {
          registerSubtree(child);
        }
      };
      registerSubtree(node);
      return { ...node, matched: true };
    }
    const children = node.children.flatMap((child) => {
      const next = visit(child);
      return next === null ? [] : [next];
    });
    const nodeRuns = node.cycle ? [] : (matchingRunsByDefinition.get(node.definitionId) ?? []);
    if (nodeRuns.length === 0 && children.length === 0) {
      return null;
    }
    runsByNodeKey.set(node.key, nodeRuns);
    return { ...node, matched: false, children };
  };
  const tree = fullTree.flatMap((node) => {
    const next = visit(node);
    return next === null ? [] : [next];
  });
  return { tree, runsByNodeKey, runsByDefinition };
}
