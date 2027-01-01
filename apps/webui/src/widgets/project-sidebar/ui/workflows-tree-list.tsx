// biome-ignore-all lint/style/noExcessiveLinesPerFile: workflow tree rows keep subflow, container drill and run actions together
import type { WorkflowDefinition, WorkflowRun } from '@harnesys/contracts';
import {
  AlertTriangleIcon,
  ArchiveIcon,
  ArchiveRestoreIcon,
  ChevronDownIcon,
  LayersIcon,
  Trash2Icon,
  WorkflowIcon,
} from 'lucide-react';
import type { WorkflowDrillStep } from '@/features/workflows/common';
import {
  drillPathKey,
  workflowNodeAppearance,
  workflowRunStatusVisual,
} from '@/features/workflows/common';
import {
  buildWorkflowContainerRows,
  buildWorkflowTree,
  EMPTY_WORKFLOW_DRILL_PATH,
  pickActiveWorkflowRun,
  resolveWorkflowTreeSpec,
  type WorkflowContainerTreeRow,
  type WorkflowTreeNode,
  workflowVersionLabel,
} from '@/features/workflows/library';
import { isSearchableQuery } from '@/shared/lib/searchable-query';
import { cn } from '@/shared/lib/utils';
import { RowActivityTrailing, workflowRunActivity } from '../model/row-status';
import { useWorkflowRunsCollapse } from '../model/workflows-runs-collapse.store';
import {
  buildWorkflowSidebarView,
  groupWorkflowRunsByDefinition,
  isWorkflowDefinitionArchived,
  workflowRowTestId,
  workflowSubflowBadgeCount,
} from '../model/workflows-section-view';
import { SectionSearchEmpty } from './section-search';
import { SidebarCardAction } from './sidebar-card-action';
import { SidebarCardRow } from './sidebar-card-row';

export interface WorkflowsTreeListProps {
  definitions: readonly WorkflowDefinition[];
  runs: readonly WorkflowRun[];
  query: string;
  activeWorkflowId: string | null;
  activeDrillPath?: readonly WorkflowDrillStep[];
  activeRunId?: string | null;
  archivedView?: boolean;
  includeArchived?: boolean;
  onClear: () => void;
  onOpen: (definition: WorkflowDefinition) => void;
  onOpenDrillPath?: (definition: WorkflowDefinition, path: readonly WorkflowDrillStep[]) => void;
  onToggleArchiveDefinition?: (definition: WorkflowDefinition) => void;
  onDeleteDefinition?: (definition: WorkflowDefinition) => void;
}

export function WorkflowsTreeList({
  definitions,
  runs,
  query,
  activeWorkflowId,
  activeDrillPath = EMPTY_WORKFLOW_DRILL_PATH,
  activeRunId = null,
  archivedView = false,
  includeArchived = archivedView,
  onClear,
  onOpen,
  onOpenDrillPath,
  onToggleArchiveDefinition,
  onDeleteDefinition,
}: WorkflowsTreeListProps) {
  const collapsedRunKeys = useWorkflowRunsCollapse((state) => state.collapsedKeys);
  const toggleRunsCollapsed = useWorkflowRunsCollapse((state) => state.toggleCollapsed);
  const searchActive = isSearchableQuery(query);
  const fullTree = buildWorkflowTree(definitions);
  const view = buildWorkflowSidebarView(fullTree, [], query, { includeArchived });
  const activeDrillKey = drillPathKey(activeDrillPath);
  const runsByDefinition = groupWorkflowRunsByDefinition(runs);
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
          activeDrillPath={activeDrillPath}
          activeDrillKey={activeDrillKey}
          activeRunId={activeRunId}
          runsByDefinition={runsByDefinition}
          collapsedRunKeys={collapsedRunKeys}
          onToggleRuns={toggleRunsCollapsed}
          archivedView={archivedView}
          onOpen={onOpen}
          onOpenDrillPath={onOpenDrillPath}
          onToggleArchiveDefinition={onToggleArchiveDefinition}
          onDeleteDefinition={onDeleteDefinition}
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
  activeDrillPath,
  activeDrillKey,
  activeRunId,
  archivedView,
  runsByDefinition,
  collapsedRunKeys,
  onToggleRuns,
  onOpen,
  onOpenDrillPath,
  onToggleArchiveDefinition,
  onDeleteDefinition,
}: {
  node: WorkflowTreeNode;
  depth: number;
  searchActive: boolean;
  activeWorkflowId: string | null;
  activeDrillPath: readonly WorkflowDrillStep[];
  activeDrillKey: string;
  activeRunId: string | null;
  archivedView: boolean;
  runsByDefinition: ReadonlyMap<string, WorkflowRun[]>;
  collapsedRunKeys: readonly string[];
  onToggleRuns: (key: string) => void;
  onOpen: (definition: WorkflowDefinition) => void;
  onOpenDrillPath?: (definition: WorkflowDefinition, path: readonly WorkflowDrillStep[]) => void;
  onToggleArchiveDefinition?: (definition: WorkflowDefinition) => void;
  onDeleteDefinition?: (definition: WorkflowDefinition) => void;
}) {
  const hasChildren = node.children.length > 0;
  const definition = node.definition;
  const containerRows =
    definition === null
      ? []
      : buildWorkflowContainerRows(resolveWorkflowTreeSpec(definition), `containers:${node.key}`);
  const hasNested = hasChildren || containerRows.length > 0;
  const unresolvedSubflowCount = hasChildren ? 0 : workflowSubflowBadgeCount(node);
  const definitionId = definition?.id ?? node.definitionId;
  const definitionRuns = runsByDefinition.get(definitionId);
  const subflowsExpanded = searchActive || !collapsedRunKeys.includes(`subflows:${node.key}`);
  const subflowsExpansion = {
    hasChildren: hasNested,
    expanded: hasNested && subflowsExpanded,
    showChildren: hasNested && subflowsExpanded,
  };
  const subflowsToggleLabel = subflowsExpansion.expanded
    ? `Collapse subflows for ${node.label}`
    : `Expand subflows for ${node.label}`;
  const subflowsAction = hasNested ? (
    <SidebarCardAction
      label={subflowsToggleLabel}
      icon={
        <ChevronDownIcon
          className={cn('transition-transform', !subflowsExpansion.expanded && '-rotate-90')}
        />
      }
      aria-expanded={subflowsExpansion.expanded}
      disabled={searchActive}
      data-testid={`workflow-row-subflows-toggle-${node.key}`}
      onClick={(event) => {
        event.stopPropagation();
        onToggleRuns(`subflows:${node.key}`);
      }}
    />
  ) : null;
  const activeRun = pickActiveWorkflowRun(definitionRuns);
  const activity = activeRun === null ? null : workflowRunActivity(activeRun);
  const definitionArchived = definition !== null && isWorkflowDefinitionArchived(definition);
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
  const deleteAction =
    definition !== null && definitionArchived && onDeleteDefinition !== undefined ? (
      <SidebarCardAction
        label="Delete workflow permanently"
        icon={<Trash2Icon />}
        destructive
        data-testid={`workflow-delete-permanent-${definition.id}`}
        onClick={(event) => {
          event.stopPropagation();
          onDeleteDefinition(definition);
        }}
      />
    ) : null;
  const actionCount =
    Number(subflowsAction !== null) +
    Number(archiveAction !== null) +
    Number(deleteAction !== null);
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
            activeRunId === null &&
            activeDrillPath.length === 0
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
          actions={
            actionCount > 0 ? (
              <>
                {subflowsAction}
                {archiveAction}
                {deleteAction}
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
      {hasNested && subflowsExpansion.showChildren ? (
        <div className="ml-[12px] flex flex-col gap-1 border-border/50 border-l pb-1 pl-2">
          {definition !== null
            ? containerRows.map((row) => (
                <WorkflowContainerRow
                  key={row.key}
                  row={row}
                  definition={definition}
                  depth={depth + 1}
                  searchActive={searchActive}
                  activeWorkflowId={activeWorkflowId}
                  activeDrillKey={activeDrillKey}
                  activeRunId={activeRunId}
                  collapsedRunKeys={collapsedRunKeys}
                  onToggleRuns={onToggleRuns}
                  onOpenDrillPath={onOpenDrillPath}
                />
              ))
            : null}
          {node.children.map((child) => (
            <WorkflowTreeBranch
              key={child.key}
              node={child}
              depth={depth + 1}
              searchActive={searchActive}
              activeWorkflowId={activeWorkflowId}
              activeDrillPath={activeDrillPath}
              activeDrillKey={activeDrillKey}
              activeRunId={activeRunId}
              archivedView={archivedView}
              runsByDefinition={runsByDefinition}
              collapsedRunKeys={collapsedRunKeys}
              onToggleRuns={onToggleRuns}
              onOpen={onOpen}
              onOpenDrillPath={onOpenDrillPath}
              onToggleArchiveDefinition={onToggleArchiveDefinition}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function WorkflowContainerRow({
  row,
  definition,
  depth,
  searchActive,
  activeWorkflowId,
  activeDrillKey,
  activeRunId,
  collapsedRunKeys,
  onToggleRuns,
  onOpenDrillPath,
}: {
  row: WorkflowContainerTreeRow;
  definition: WorkflowDefinition;
  depth: number;
  searchActive: boolean;
  activeWorkflowId: string | null;
  activeDrillKey: string;
  activeRunId: string | null;
  collapsedRunKeys: readonly string[];
  onToggleRuns: (key: string) => void;
  onOpenDrillPath?: (definition: WorkflowDefinition, path: readonly WorkflowDrillStep[]) => void;
}) {
  const hasChildren = row.children.length > 0;
  const expanded = searchActive || !collapsedRunKeys.includes(`drill:${row.key}`);
  const selected =
    activeWorkflowId === definition.id &&
    activeRunId === null &&
    drillPathKey(row.drillPath) === activeDrillKey;
  const appearance = workflowNodeAppearance(row.nodeType);
  const Icon = appearance.icon;
  return (
    <div data-tree-key={row.key} data-depth={depth}>
      <div className="flex items-center gap-1">
        {hasChildren ? (
          <SidebarCardAction
            label={expanded ? `Collapse ${row.label}` : `Expand ${row.label}`}
            icon={
              <ChevronDownIcon className={cn('transition-transform', !expanded && '-rotate-90')} />
            }
            aria-expanded={expanded}
            disabled={searchActive}
            data-testid={`workflow-drill-toggle-${row.key}`}
            onClick={(event) => {
              event.stopPropagation();
              onToggleRuns(`drill:${row.key}`);
            }}
          />
        ) : null}
        <button
          type="button"
          className={cn(
            'flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1 text-left text-xs transition-colors hover:bg-accent',
            selected ? 'bg-muted text-foreground' : 'text-muted-foreground',
          )}
          data-testid={`workflow-drill-row-${row.key}`}
          data-selected={selected ? 'true' : 'false'}
          onClick={() => onOpenDrillPath?.(definition, row.drillPath)}
        >
          <span
            className={cn(
              'flex size-6 shrink-0 items-center justify-center rounded-md',
              appearance.iconWrap,
            )}
          >
            <Icon className="size-3" aria-hidden="true" />
          </span>
          <span className="truncate">{row.label}</span>
        </button>
      </div>
      {hasChildren && expanded ? (
        <div className="ml-[12px] flex flex-col gap-1 border-border/50 border-l py-1 pl-2">
          {row.children.map((child) => (
            <WorkflowContainerRow
              key={child.key}
              row={child}
              definition={definition}
              depth={depth + 1}
              searchActive={searchActive}
              activeWorkflowId={activeWorkflowId}
              activeDrillKey={activeDrillKey}
              activeRunId={activeRunId}
              collapsedRunKeys={collapsedRunKeys}
              onToggleRuns={onToggleRuns}
              onOpenDrillPath={onOpenDrillPath}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
