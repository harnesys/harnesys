import type { WorkflowRun } from '@harnesys/contracts';
import type { UseQueryResult } from '@tanstack/react-query';
import { PlayIcon, RefreshCwIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { filterWorkflowRuns } from '@/features/workflows/library';
import { useWorkflowsFilter } from '../model/workflows-filter.store';
import { SectionSearchEmpty } from './section-search';
import { SidebarEmpty } from './sidebar-empty';
import { SidebarGroup } from './sidebar-group';
import { SidebarSkeleton } from './sidebar-skeleton';
import { WorkflowSidebarRunRow } from './workflows-run-row';

export const SIDEBAR_RUNS_LIMIT = 100;

export function WorkflowRunsSection({
  runsQuery,
  allRuns,
  query,
  activeRunId,
  archivedView,
  onClearSearch,
  onOpenRun,
  onToggleArchiveRun,
  onDeleteRun,
}: {
  runsQuery: Pick<
    UseQueryResult<WorkflowRun[]>,
    'data' | 'isPending' | 'isError' | 'isFetching' | 'refetch'
  >;
  allRuns: readonly WorkflowRun[];
  query: string;
  activeRunId: string | null;
  archivedView: boolean;
  onClearSearch: () => void;
  onOpenRun: (run: WorkflowRun) => void;
  onToggleArchiveRun: (run: WorkflowRun) => void;
  onDeleteRun?: (run: WorkflowRun) => void;
}) {
  const expanded = useWorkflowsFilter((state) => state.runsExpanded);
  const toggleExpanded = useWorkflowsFilter((state) => state.toggleRunsExpanded);
  const matchingRuns = filterWorkflowRuns(allRuns, { query });
  const runsCapped = (runsQuery.data?.length ?? 0) >= SIDEBAR_RUNS_LIMIT;
  let content: ReactNode;
  if (runsQuery.isPending) {
    content = <SidebarSkeleton rows={2} />;
  } else if (runsQuery.isError) {
    content = (
      <SidebarEmpty
        icon={PlayIcon}
        title="Failed to load runs"
        actionLabel={runsQuery.isFetching ? 'Retrying…' : 'Try again'}
        actionIcon={RefreshCwIcon}
        actionIconClassName={runsQuery.isFetching ? 'animate-spin' : undefined}
        disabled={runsQuery.isFetching}
        aria-busy={runsQuery.isFetching}
        onAction={() => void runsQuery.refetch()}
        testId="workflow-runs-error"
      />
    );
  } else if (allRuns.length === 0) {
    content = archivedView ? (
      <SidebarEmpty
        title="No archived runs"
        hint="Archived workflow runs are kept here."
        icon={PlayIcon}
        testId="workflow-runs-archived-empty"
      />
    ) : (
      <SidebarEmpty
        title="No runs yet"
        hint="Runs appear here when a workflow starts."
        icon={PlayIcon}
        testId="workflow-runs-empty"
      />
    );
  } else if (matchingRuns.length === 0) {
    content = <SectionSearchEmpty onClear={onClearSearch} testId="workflow-runs-search-empty" />;
  } else {
    content = matchingRuns.map((run) => (
      <WorkflowSidebarRunRow
        key={run.id}
        run={run}
        testId={`workflow-run-row-${run.id}`}
        selected={activeRunId === run.id}
        onOpen={() => onOpenRun(run)}
        onToggleArchive={() => onToggleArchiveRun(run)}
        {...(onDeleteRun === undefined ? {} : { onDelete: () => onDeleteRun(run) })}
      />
    ));
  }
  return (
    <SidebarGroup
      testId="workflows-runs-section"
      bodyTestId="workflows-runs-list"
      expanded={expanded}
      onToggle={toggleExpanded}
      icon={<PlayIcon />}
      label="Runs"
      count={matchingRuns.length}
      toggleTestId="workflows-runs-toggle"
    >
      {runsCapped ? (
        <p
          className="px-2 py-0.5 text-[10px] text-muted-foreground"
          data-testid="workflows-sidebar-runs-limit-notice"
        >
          Showing latest {SIDEBAR_RUNS_LIMIT} runs; search covers loaded runs.
        </p>
      ) : null}
      {content}
    </SidebarGroup>
  );
}
