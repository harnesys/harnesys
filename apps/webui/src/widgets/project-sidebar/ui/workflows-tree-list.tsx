import type { WorkflowDefinition, WorkflowRun } from '@harnesys/contracts';
import {
  AlertTriangleIcon,
  ArchiveIcon,
  ArchiveRestoreIcon,
  ChevronDownIcon,
  LayersIcon,
  WorkflowIcon,
} from 'lucide-react';
import {
  buildWorkflowTree,
  pickActiveWorkflowRun,
  type WorkflowTreeNode,
  workflowDefinitionMeta,
} from '@/features/workflows/library';
import { isSearchableQuery } from '@/shared/lib/searchable-query';
import { cn } from '@/shared/lib/utils';
import { Skeleton } from '@/shared/ui/skeleton';
import { RowActivityTrailing, workflowRunActivity } from '../model/row-status';
import { useWorkflowRunsCollapse } from '../model/workflows-runs-collapse.store';
import {
  buildWorkflowSidebarView,
  isWorkflowDefinitionArchived,
  workflowRowTestId,
  workflowRunRowTestId,
  workflowRunsRowExpansion,
  workflowSubflowBadgeCount,
} from '../model/workflows-section-view';
import { SectionSearchEmpty } from './section-search';
import { SidebarCardAction } from './sidebar-card-action';
import { SidebarCardRow } from './sidebar-card-row';
import { SidebarEmpty } from './sidebar-empty';
import { WorkflowSidebarRunRow } from './workflows-run-row';

export interface WorkflowsTreeListProps {
  loading: boolean;
  error: boolean;
  total: number;
  definitions: readonly WorkflowDefinition[];
  runs: readonly WorkflowRun[];
  query: string;
  activeWorkflowId: string | null;
  archivedView?: boolean;
  includeArchived?: boolean;
  onClear: () => void;
  onOpen: (definition: WorkflowDefinition) => void;
  onOpenRun: (run: WorkflowRun) => void;
  onToggleArchiveDefinition?: (definition: WorkflowDefinition) => void;
  onToggleArchiveRun?: (run: WorkflowRun) => void;
}

export function WorkflowsTreeList({
  loading,
  error,
  total,
  definitions,
  runs,
  query,
  activeWorkflowId,
  archivedView = false,
  includeArchived = archivedView,
  onClear,
  onOpen,
  onOpenRun,
  onToggleArchiveDefinition,
  onToggleArchiveRun,
}: WorkflowsTreeListProps) {
  const collapsedRunKeys = useWorkflowRunsCollapse((state) => state.collapsedKeys);
  const toggleRunsCollapsed = useWorkflowRunsCollapse((state) => state.toggleCollapsed);
  if (loading) {
    return (
      <div className="flex flex-col gap-1 px-1">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-full" />
      </div>
    );
  }
  if (error) {
    return (
      <SidebarEmpty icon={WorkflowIcon} title="Failed to load workflows" testId="workflows-error" />
    );
  }
  if (total === 0) {
    return archivedView ? (
      <SidebarEmpty
        title="No archived workflows"
        hint="Archived workflows are kept here."
        icon={WorkflowIcon}
        testId="workflows-archived-empty"
      />
    ) : (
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
  const view = buildWorkflowSidebarView(fullTree, runs, query, { includeArchived });
  if (view.tree.length === 0) {
    return <SectionSearchEmpty onClear={onClear} testId="workflows-search-empty" />;
  }
  return (
    <>
      {view.tree.map((node) => (
        <WorkflowTreeBranch
          key={node.key}
          node={node}
          depth={0}
          searchActive={searchActive}
          activeWorkflowId={activeWorkflowId}
          runsByNodeKey={view.runsByNodeKey}
          runsByDefinition={view.runsByDefinition}
          collapsedRunKeys={collapsedRunKeys}
          onToggleRuns={toggleRunsCollapsed}
          archivedView={archivedView}
          onOpen={onOpen}
          onOpenRun={onOpenRun}
          onToggleArchiveDefinition={onToggleArchiveDefinition}
          onToggleArchiveRun={onToggleArchiveRun}
        />
      ))}
    </>
  );
}

function WorkflowTreeBranch({
  node,
  depth,
  searchActive,
  activeWorkflowId,
  archivedView,
  runsByNodeKey,
  runsByDefinition,
  collapsedRunKeys,
  onToggleRuns,
  onOpen,
  onOpenRun,
  onToggleArchiveDefinition,
  onToggleArchiveRun,
}: {
  node: WorkflowTreeNode;
  depth: number;
  searchActive: boolean;
  activeWorkflowId: string | null;
  archivedView: boolean;
  runsByNodeKey: ReadonlyMap<string, WorkflowRun[]>;
  runsByDefinition: ReadonlyMap<string, WorkflowRun[]>;
  collapsedRunKeys: readonly string[];
  onToggleRuns: (key: string) => void;
  onOpen: (definition: WorkflowDefinition) => void;
  onOpenRun: (run: WorkflowRun) => void;
  onToggleArchiveDefinition?: (definition: WorkflowDefinition) => void;
  onToggleArchiveRun?: (run: WorkflowRun) => void;
}) {
  const hasChildren = node.children.length > 0;
  const definition = node.definition;
  const badgeCount = workflowSubflowBadgeCount(node);
  const definitionId = definition?.id ?? node.definitionId;
  const definitionRuns = runsByDefinition.get(definitionId);
  const visibleRuns = runsByNodeKey.get(node.key) ?? [];
  const runsExpansion = workflowRunsRowExpansion(
    visibleRuns,
    collapsedRunKeys,
    node.key,
    searchActive,
  );
  const activeRun = pickActiveWorkflowRun(definitionRuns);
  const activity = activeRun === null ? null : workflowRunActivity(activeRun);
  const definitionArchived = definition !== null && isWorkflowDefinitionArchived(definition);
  const runsToggleLabel = runsExpansion.expanded
    ? `Collapse runs for ${node.label}`
    : `Expand runs for ${node.label}`;
  const archiveAction =
    definition === null || (archivedView && !definitionArchived) ? null : (
      <SidebarCardAction
        label={definitionArchived ? 'Restore workflow' : 'Archive workflow'}
        icon={definitionArchived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
        data-testid={
          definitionArchived
            ? `workflow-restore-${definition.id}`
            : `workflow-archive-${definition.id}`
        }
        onClick={(event) => {
          event.stopPropagation();
          onToggleArchiveDefinition?.(definition);
        }}
      />
    );
  const runsAction = runsExpansion.hasRuns ? (
    <SidebarCardAction
      label={runsToggleLabel}
      title={searchActive ? 'Clear search to toggle runs' : runsToggleLabel}
      icon={
        <ChevronDownIcon
          className={cn('transition-transform', !runsExpansion.expanded && '-rotate-90')}
          aria-hidden="true"
        />
      }
      aria-expanded={runsExpansion.expanded}
      disabled={searchActive}
      data-testid={`workflow-row-runs-toggle-${node.key}`}
      onClick={(event) => {
        event.stopPropagation();
        onToggleRuns(node.key);
      }}
    />
  ) : null;
  const actionCount = Number(archiveAction !== null) + Number(runsAction !== null);
  return (
    <div data-tree-key={node.key} data-depth={depth}>
      <div>
        <SidebarCardRow
          testId={workflowRowTestId(node)}
          archived={definitionArchived}
          actionsCount={actionCount > 0 ? actionCount : undefined}
          dataAttributes={{
            'data-node-key': node.key,
            'data-depth': String(depth),
            'data-availability': node.availability,
            'data-archived': definitionArchived ? 'true' : 'false',
          }}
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
              : workflowDefinitionMeta(
                  definition,
                  definitionRuns === undefined ? undefined : definitionRuns.length,
                )
          }
          metaRight={
            activity !== null && activeRun !== null ? (
              <span
                className="inline-flex shrink-0 items-center"
                title={`Workflow run ${activeRun.id.slice(0, 8)} is ${activeRun.status}`}
                data-testid={`workflow-row-activity-${node.key}`}
                data-run-status={activeRun.status}
              >
                <RowActivityTrailing activity={activity} />
              </span>
            ) : null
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
          actions={
            actionCount > 0 ? (
              <>
                {archiveAction}
                {runsAction}
              </>
            ) : undefined
          }
          onClick={() => {
            if (definition !== null) {
              onOpen(definition);
            }
          }}
        />
      </div>
      {runsExpansion.showRuns || hasChildren ? (
        <div className="ml-[12px] border-border/50 border-l pb-1 pl-1">
          {runsExpansion.showRuns ? (
            <div className="flex flex-col gap-0.5" data-testid={`workflow-row-runs-${node.key}`}>
              {visibleRuns.map((run) => (
                <WorkflowSidebarRunRow
                  key={run.id}
                  run={run}
                  testId={workflowRunRowTestId(node, run.id)}
                  onOpen={() => onOpenRun(run)}
                  onToggleArchive={() => onToggleArchiveRun?.(run)}
                />
              ))}
            </div>
          ) : null}
          {node.children.map((child) => (
            <WorkflowTreeBranch
              key={child.key}
              node={child}
              depth={depth + 1}
              searchActive={searchActive}
              activeWorkflowId={activeWorkflowId}
              archivedView={archivedView}
              runsByNodeKey={runsByNodeKey}
              runsByDefinition={runsByDefinition}
              collapsedRunKeys={collapsedRunKeys}
              onToggleRuns={onToggleRuns}
              onOpen={onOpen}
              onOpenRun={onOpenRun}
              onToggleArchiveDefinition={onToggleArchiveDefinition}
              onToggleArchiveRun={onToggleArchiveRun}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
