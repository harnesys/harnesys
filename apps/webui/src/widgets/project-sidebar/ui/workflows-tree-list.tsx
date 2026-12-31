import type { WorkflowDefinition, WorkflowRun } from '@harnesys/contracts';
import {
  AlertTriangleIcon,
  ArchiveIcon,
  ArchiveRestoreIcon,
  ChevronDownIcon,
  LayersIcon,
  PlayIcon,
  WorkflowIcon,
} from 'lucide-react';
import { workflowRunStatusVisual } from '@/features/workflows/common/model/step-status';
import {
  buildWorkflowTree,
  pickActiveWorkflowRun,
  type WorkflowTreeNode,
  workflowVersionLabel,
} from '@/features/workflows/library';
import { isSearchableQuery } from '@/shared/lib/searchable-query';
import { cn } from '@/shared/lib/utils';
import { RowActivityTrailing, workflowRunActivity } from '../model/row-status';
import { useWorkflowRunsCollapse } from '../model/workflows-runs-collapse.store';
import {
  buildWorkflowSidebarView,
  isWorkflowDefinitionArchived,
  workflowRowTestId,
  workflowRunRowTestId,
  workflowRunsRowExpansion,
  workflowSubflowBadgeCount,
  workflowTreeRowExpansion,
} from '../model/workflows-section-view';
import { SectionSearchEmpty } from './section-search';
import { SidebarCardAction } from './sidebar-card-action';
import { SidebarCardRow } from './sidebar-card-row';
import { WorkflowSidebarRunRow } from './workflows-run-row';

export interface WorkflowsTreeListProps {
  definitions: readonly WorkflowDefinition[];
  runs: readonly WorkflowRun[];
  query: string;
  activeWorkflowId: string | null;
  activeRunId?: string | null;
  archivedView?: boolean;
  includeArchived?: boolean;
  onClear: () => void;
  onOpen: (definition: WorkflowDefinition) => void;
  onOpenRun: (run: WorkflowRun) => void;
  onToggleArchiveDefinition?: (definition: WorkflowDefinition) => void;
  onToggleArchiveRun?: (run: WorkflowRun) => void;
}

export function WorkflowsTreeList({
  definitions,
  runs,
  query,
  activeWorkflowId,
  activeRunId = null,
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
          activeRunId={activeRunId}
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
  activeRunId,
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
  activeRunId: string | null;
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
  const unresolvedSubflowCount = hasChildren ? 0 : workflowSubflowBadgeCount(node);
  const definitionId = definition?.id ?? node.definitionId;
  const definitionRuns = runsByDefinition.get(definitionId);
  const visibleRuns = runsByNodeKey.get(node.key) ?? [];
  const runsExpansion = workflowRunsRowExpansion(
    visibleRuns,
    collapsedRunKeys,
    node.key,
    searchActive,
  );
  const subflowsExpansion = workflowTreeRowExpansion(
    { key: `subflows:${node.key}`, children: node.children },
    collapsedRunKeys,
    searchActive,
  );
  const subflowsToggleLabel = subflowsExpansion.expanded
    ? `Collapse subflows for ${node.label}`
    : `Expand subflows for ${node.label}`;
  const activeRun = pickActiveWorkflowRun(definitionRuns);
  const activity = activeRun === null ? null : workflowRunActivity(activeRun);
  const definitionArchived = definition !== null && isWorkflowDefinitionArchived(definition);
  const runsToggleLabel = runsExpansion.expanded
    ? `Collapse runs for ${node.label}`
    : `Expand runs for ${node.label}`;
  const activeInArchivedView = archivedView && definition !== null && !definitionArchived;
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
  const actionCount = Number(archiveAction !== null);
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
          selected={
            definition !== null &&
            activeWorkflowId === definition.id &&
            !visibleRuns.some((run) => run.id === activeRunId)
          }
          emphasized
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
              : workflowVersionLabel(definition)
          }
          metaRight={
            activity !== null && activeRun !== null ? (
              <span
                className="inline-flex shrink-0 items-center"
                title={`Workflow run ${activeRun.id.slice(0, 8)} is ${workflowRunStatusVisual(activeRun.status).label}`}
                data-testid={`workflow-row-activity-${node.key}`}
                data-run-status={activeRun.status}
              >
                <RowActivityTrailing activity={activity} />
              </span>
            ) : null
          }
          tags={
            unresolvedSubflowCount > 0 || node.cycle || activeInArchivedView ? (
              <span className="flex shrink-0 items-center gap-1">
                {activeInArchivedView ? (
                  <span
                    className="rounded bg-muted px-1 py-0.5 text-[9px] text-muted-foreground"
                    title="Active workflow with archived runs"
                    data-testid={`workflow-row-active-in-archived-${node.key}`}
                  >
                    active
                  </span>
                ) : null}
                {unresolvedSubflowCount > 0 ? (
                  <span
                    className="inline-flex items-center gap-0.5 rounded bg-muted px-1 py-0.5 font-mono text-[9px] text-muted-foreground"
                    title={`${unresolvedSubflowCount} missing subflow${unresolvedSubflowCount === 1 ? '' : 's'}`}
                    data-testid={`workflow-row-subflows-${node.key}`}
                  >
                    <LayersIcon className="size-2.5" aria-hidden="true" />
                    {unresolvedSubflowCount}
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
          actions={actionCount > 0 ? archiveAction : undefined}
          onClick={() => {
            if (definition !== null) {
              onOpen(definition);
            }
          }}
        />
      </div>
      {runsExpansion.hasRuns || hasChildren ? (
        <div className="ml-[12px] flex flex-col gap-1 border-border/50 border-l pb-1 pl-2">
          {runsExpansion.hasRuns ? (
            <div className="flex flex-col gap-0.5">
              <button
                type="button"
                className="flex min-w-0 items-center gap-1 rounded-md px-2 py-1 text-left font-semibold text-[11px] text-sidebar-foreground/50 transition-colors hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground disabled:pointer-events-none disabled:opacity-60"
                aria-label={runsToggleLabel}
                title={searchActive ? 'Clear search to toggle runs' : runsToggleLabel}
                aria-expanded={runsExpansion.expanded}
                disabled={searchActive}
                data-testid={`workflow-row-runs-toggle-${node.key}`}
                onClick={() => onToggleRuns(node.key)}
              >
                <ChevronDownIcon
                  className={cn(
                    'size-3 shrink-0 transition-transform',
                    !runsExpansion.expanded && '-rotate-90',
                  )}
                  aria-hidden="true"
                />
                <PlayIcon className="size-3 shrink-0" aria-hidden="true" />
                <span>Runs</span>
                <span className="font-mono font-normal text-[10px] text-muted-foreground/70">
                  {visibleRuns.length}
                </span>
              </button>
              {runsExpansion.showRuns ? (
                <div
                  className="flex flex-col gap-0.5"
                  data-testid={`workflow-row-runs-${node.key}`}
                >
                  {visibleRuns.map((run) => (
                    <WorkflowSidebarRunRow
                      key={run.id}
                      run={run}
                      testId={workflowRunRowTestId(node, run.id)}
                      selected={activeRunId === run.id}
                      onOpen={() => onOpenRun(run)}
                      onToggleArchive={() => onToggleArchiveRun?.(run)}
                    />
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
          {hasChildren ? (
            <div className="flex flex-col gap-0.5">
              <button
                type="button"
                className="flex min-w-0 items-center gap-1 rounded-md px-2 py-1 text-left font-semibold text-[11px] text-sidebar-foreground/50 transition-colors hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground disabled:pointer-events-none disabled:opacity-60"
                aria-label={subflowsToggleLabel}
                title={searchActive ? 'Clear search to toggle subflows' : subflowsToggleLabel}
                aria-expanded={subflowsExpansion.expanded}
                disabled={searchActive}
                data-testid={`workflow-row-subflows-toggle-${node.key}`}
                onClick={() => onToggleRuns(`subflows:${node.key}`)}
              >
                <ChevronDownIcon
                  className={cn(
                    'size-3 shrink-0 transition-transform',
                    !subflowsExpansion.expanded && '-rotate-90',
                  )}
                  aria-hidden="true"
                />
                <LayersIcon className="size-3 shrink-0" aria-hidden="true" />
                <span>Subflows</span>
                <span className="font-mono font-normal text-[10px] text-muted-foreground/70">
                  {node.children.length}
                </span>
              </button>
              {subflowsExpansion.showChildren
                ? node.children.map((child) => (
                    <WorkflowTreeBranch
                      key={child.key}
                      node={child}
                      depth={depth + 1}
                      searchActive={searchActive}
                      activeWorkflowId={activeWorkflowId}
                      activeRunId={activeRunId}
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
                  ))
                : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
