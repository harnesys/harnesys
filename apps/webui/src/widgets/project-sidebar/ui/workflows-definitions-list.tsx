import type { WorkflowDefinition, WorkflowRun, WorkflowRunStatus } from '@harnesys/contracts';
import { AlertTriangleIcon, LayersIcon, WorkflowIcon } from 'lucide-react';
import {
  buildWorkflowTree,
  filterWorkflowDefinitions,
  filterWorkflowTree,
  type WorkflowTreeNode,
  workflowDefinitionMeta,
} from '@/features/workflows/library';
import { isSearchableQuery } from '@/shared/lib/searchable-query';
import { cn } from '@/shared/lib/utils';
import { Skeleton } from '@/shared/ui/skeleton';
import { type StatusDotTone, StatusDot } from '@/shared/ui/status-dot';
import { workflowRowTestId, workflowSubflowBadgeCount } from '../model/workflows-section-view';
import { SectionSearchEmpty } from './section-search';
import { SidebarCardRow } from './sidebar-card-row';
import { SidebarEmpty } from './sidebar-empty';

export interface WorkflowsDefinitionsListProps {
  loading: boolean;
  error: boolean;
  total: number;
  definitions: readonly WorkflowDefinition[];
  runs?: readonly WorkflowRun[];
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
  runs = [],
  query,
  activeWorkflowId,
  onClear,
  onOpen,
}: WorkflowsDefinitionsListProps) {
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
  const runsByDefinition = new Map<string, WorkflowRun[]>();
  for (const run of runs) {
    const list = runsByDefinition.get(run.definitionId);
    if (list === undefined) {
      runsByDefinition.set(run.definitionId, [run]);
    } else {
      list.push(run);
    }
  }
  return (
    <>
      {tree.map((node) => (
        <WorkflowTreeBranch
          key={node.key}
          node={node}
          depth={0}
          activeWorkflowId={activeWorkflowId}
          runsByDefinition={runsByDefinition}
          onOpen={onOpen}
        />
      ))}
    </>
  );
}

const ACTIVE_RUN_PRIORITY: Record<string, number> = {
  running: 5,
  waiting: 4,
  waiting_capacity: 3,
  paused: 2,
  queued: 1,
};

function pickActiveRun(runs: readonly WorkflowRun[] | undefined): WorkflowRun | null {
  if (runs === undefined) {
    return null;
  }
  let best: WorkflowRun | null = null;
  let bestPriority = 0;
  for (const run of runs) {
    const priority = ACTIVE_RUN_PRIORITY[run.status] ?? 0;
    if (priority > bestPriority) {
      best = run;
      bestPriority = priority;
    }
  }
  return best;
}

function runActivity(run: WorkflowRun): { label: string; tone: StatusDotTone } {
  const status: WorkflowRunStatus = run.status;
  if (status === 'running') {
    return { label: 'Running', tone: 'live' };
  }
  if (status === 'waiting' || status === 'waiting_capacity') {
    return { label: status === 'waiting' ? 'Waiting' : 'Waiting', tone: 'wait' };
  }
  if (status === 'paused') {
    return { label: 'Paused', tone: 'warn' };
  }
  return { label: 'Queued', tone: 'info' };
}

function WorkflowTreeBranch({
  node,
  depth,
  activeWorkflowId,
  runsByDefinition,
  onOpen,
}: {
  node: WorkflowTreeNode;
  depth: number;
  activeWorkflowId: string | null;
  runsByDefinition: ReadonlyMap<string, WorkflowRun[]>;
  onOpen: (definition: WorkflowDefinition) => void;
}) {
  const hasChildren = node.children.length > 0;
  const definition = node.definition;
  const badgeCount = workflowSubflowBadgeCount(node);
  const definitionId = definition?.id ?? node.definitionId;
  const definitionRuns = runsByDefinition.get(definitionId);
  const activeRun = pickActiveRun(definitionRuns);
  const activity = activeRun === null ? null : runActivity(activeRun);
  return (
    <div data-tree-key={node.key} data-depth={depth}>
      <div style={{ paddingLeft: depth * 12 }}>
        <SidebarCardRow
          testId={workflowRowTestId(node)}
          dataAttributes={{
            'data-node-key': node.key,
            'data-depth': String(depth),
            'data-availability': node.availability,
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
          tags={
            activity !== null || badgeCount > 0 || node.cycle ? (
              <span className="flex shrink-0 items-center gap-1">
                {activity !== null && activeRun !== null ? (
                  <span
                    className="inline-flex items-center gap-1 rounded bg-muted px-1 py-0.5 text-[9px] text-muted-foreground"
                    title={`Workflow run ${activeRun.id.slice(0, 8)} is ${activeRun.status}`}
                    data-testid={`workflow-row-activity-${node.key}`}
                    data-run-status={activeRun.status}
                  >
                    <StatusDot tone={activity.tone} label={activity.label} />
                    {activity.label}
                  </span>
                ) : null}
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
      {hasChildren ? (
        <div className="ml-[13px] border-sidebar-border/60 border-l pl-0.5">
          {node.children.map((child) => (
            <WorkflowTreeBranch
              key={child.key}
              node={child}
              depth={depth + 1}
              activeWorkflowId={activeWorkflowId}
              runsByDefinition={runsByDefinition}
              onOpen={onOpen}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
