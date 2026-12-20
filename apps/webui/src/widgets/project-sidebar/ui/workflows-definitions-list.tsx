import type { WorkflowDefinition } from '@harnesys/contracts';
import { AlertTriangleIcon, ChevronRightIcon, LayersIcon, WorkflowIcon } from 'lucide-react';
import {
  buildWorkflowTree,
  collectWorkflowTreeExpandableKeys,
  filterWorkflowDefinitions,
  filterWorkflowTree,
  useWorkflowTreeExpand,
  type WorkflowTreeNode,
  workflowDefinitionMeta,
} from '@/features/workflows/library';
import { isSearchableQuery } from '@/shared/lib/searchable-query';
import { cn } from '@/shared/lib/utils';
import { Skeleton } from '@/shared/ui/skeleton';
import {
  workflowRowTestId,
  workflowSubflowBadgeCount,
  workflowTreeRowExpansion,
} from '../model/workflows-section-view';
import { SectionSearchEmpty } from './section-search';
import { SidebarCardRow } from './sidebar-card-row';
import { SidebarEmpty } from './sidebar-empty';

export interface WorkflowsDefinitionsListProps {
  loading: boolean;
  error: boolean;
  total: number;
  definitions: readonly WorkflowDefinition[];
  query: string;
  activeWorkflowId: string | null;
  onClear: () => void;
  onOpen: (definition: WorkflowDefinition) => void;
}

export function WorkflowsDefinitionsList({
  loading,
  error,
  total,
  definitions,
  query,
  activeWorkflowId,
  onClear,
  onOpen,
}: WorkflowsDefinitionsListProps) {
  const collapsedKeys = useWorkflowTreeExpand((state) => state.collapsedKeys);
  const toggleCollapsed = useWorkflowTreeExpand((state) => state.toggleCollapsed);
  const expandAll = useWorkflowTreeExpand((state) => state.expandAll);
  const collapseKeys = useWorkflowTreeExpand((state) => state.collapseKeys);
  if (loading) {
    return (
      <div className="flex flex-col gap-1 px-1">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-full" />
      </div>
    );
  }
  if (error) {
    return <SidebarEmpty title="Failed to load workflows" testId="workflows-error" />;
  }
  if (total === 0) {
    return (
      <SidebarEmpty
        title="No workflows yet"
        hint="Build a graph with agents, scripts and branching."
        icon={WorkflowIcon}
        testId="workflows-empty"
      />
    );
  }
  const searchActive = isSearchableQuery(query);
  const fullTree = buildWorkflowTree(definitions);
  const tree = searchActive
    ? filterWorkflowTree(fullTree, (node) => {
        if (node.definition === null) {
          const needle = query.trim().toLowerCase();
          return (
            needle.length === 0 ||
            node.label.toLowerCase().includes(needle) ||
            node.definitionId.toLowerCase().includes(needle)
          );
        }
        return filterWorkflowDefinitions([node.definition], query).length > 0;
      })
    : fullTree;
  if (tree.length === 0) {
    return <SectionSearchEmpty onClear={onClear} testId="workflows-search-empty" />;
  }
  const expandableKeys = collectWorkflowTreeExpandableKeys(tree);
  return (
    <>
      {expandableKeys.length > 0 ? (
        <div className="flex items-center justify-end gap-0.5 px-1">
          <button
            type="button"
            className="rounded px-1 py-0.5 text-[10px] text-muted-foreground transition-colors hover:bg-sidebar-accent/70 hover:text-sidebar-foreground"
            onClick={expandAll}
            data-testid="workflows-sidebar-expand-all"
          >
            Expand all
          </button>
          <button
            type="button"
            className="rounded px-1 py-0.5 text-[10px] text-muted-foreground transition-colors hover:bg-sidebar-accent/70 hover:text-sidebar-foreground"
            onClick={() => collapseKeys(expandableKeys)}
            data-testid="workflows-sidebar-collapse-all"
          >
            Collapse all
          </button>
        </div>
      ) : null}
      {tree.map((node) => (
        <WorkflowTreeBranch
          key={node.key}
          node={node}
          depth={0}
          collapsedKeys={collapsedKeys}
          searchActive={searchActive}
          activeWorkflowId={activeWorkflowId}
          onToggle={toggleCollapsed}
          onOpen={onOpen}
        />
      ))}
    </>
  );
}

function WorkflowTreeBranch({
  node,
  depth,
  collapsedKeys,
  searchActive,
  activeWorkflowId,
  onToggle,
  onOpen,
}: {
  node: WorkflowTreeNode;
  depth: number;
  collapsedKeys: readonly string[];
  searchActive: boolean;
  activeWorkflowId: string | null;
  onToggle: (key: string) => void;
  onOpen: (definition: WorkflowDefinition) => void;
}) {
  const expansion = workflowTreeRowExpansion(node, collapsedKeys, searchActive);
  const definition = node.definition;
  const badgeCount = workflowSubflowBadgeCount(node);
  return (
    <div data-tree-key={node.key} data-depth={depth}>
      <div className="relative" style={{ paddingLeft: depth * 12 }}>
        {expansion.hasChildren ? (
          <button
            type="button"
            className="absolute top-1.5 left-0 z-10 flex size-5 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-sidebar-accent/70 hover:text-sidebar-foreground"
            aria-expanded={expansion.expanded}
            aria-label={expansion.expanded ? `Collapse ${node.label}` : `Expand ${node.label}`}
            data-testid={`workflow-row-toggle-${node.key}`}
            onClick={() => onToggle(node.key)}
          >
            <ChevronRightIcon
              className={cn('size-3 transition-transform', expansion.expanded && 'rotate-90')}
              aria-hidden="true"
            />
          </button>
        ) : null}
        <SidebarCardRow
          testId={workflowRowTestId(node)}
          dataAttributes={{
            'data-node-key': node.key,
            'data-depth': String(depth),
            'data-availability': node.availability,
          }}
          className={cn(expansion.hasChildren && 'pl-4')}
          selected={definition !== null && activeWorkflowId === definition.id}
          leading={
            <span
              className={cn(
                'flex size-7 shrink-0 items-center justify-center rounded-lg',
                definition === null
                  ? 'bg-destructive/10 text-destructive'
                  : 'bg-[color-mix(in_oklab,var(--sidebar-ring)_16%,transparent)] text-[color:var(--sidebar-ring)]',
              )}
            >
              {definition === null ? (
                <AlertTriangleIcon className="size-3.5" aria-hidden="true" />
              ) : (
                <WorkflowIcon className="size-3.5" aria-hidden="true" />
              )}
            </span>
          }
          title={node.label}
          meta={
            definition === null
              ? `missing · ${node.definitionId.slice(0, 8)}…`
              : workflowDefinitionMeta(definition)
          }
          tags={
            badgeCount > 0 || node.cycle ? (
              <span className="flex shrink-0 items-center gap-1">
                {badgeCount > 0 ? (
                  <span
                    className="inline-flex items-center gap-0.5 rounded bg-muted px-1 py-0.5 font-mono text-[9px] text-muted-foreground"
                    title={`${badgeCount} subflow${badgeCount === 1 ? '' : 's'}`}
                    data-testid={`workflow-row-subflows-${node.key}`}
                  >
                    <LayersIcon className="size-2.5" aria-hidden="true" />
                    {badgeCount}
                  </span>
                ) : null}
                {node.cycle ? (
                  <span className="rounded bg-amber-500/15 px-1 py-0.5 text-[9px] text-amber-600 dark:text-amber-400">
                    cycle
                  </span>
                ) : null}
              </span>
            ) : null
          }
          onClick={() => {
            if (definition !== null) {
              onOpen(definition);
            }
          }}
        />
      </div>
      {expansion.showChildren ? (
        <div className="ml-[13px] border-sidebar-border/60 border-l pl-0.5">
          {node.children.map((child) => (
            <WorkflowTreeBranch
              key={child.key}
              node={child}
              depth={depth + 1}
              collapsedKeys={collapsedKeys}
              searchActive={searchActive}
              activeWorkflowId={activeWorkflowId}
              onToggle={onToggle}
              onOpen={onOpen}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
