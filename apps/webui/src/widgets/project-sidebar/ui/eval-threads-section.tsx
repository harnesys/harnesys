import type { EvalBenchSummary } from '@harnesys/contracts';
import { useIsFetching, useQuery } from '@tanstack/react-query';
import { MessageSquareIcon } from 'lucide-react';
import { type ReactNode, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { type Department, useDepartmentStore } from '@/entities/department';
import { useSessionStore } from '@/entities/session';
import { type Thread, toClientThread, useThreadStore } from '@/entities/thread';
import { DESK_QUERY_KEY, deskThreadsQuery, useWaitingThreads } from '@/features/desk';
import { useOrgId } from '@/shared/config/location';
import { isSearchableQuery } from '@/shared/lib/searchable-query';
import { Skeleton } from '@/shared/ui/skeleton';
import { useAllSection } from '../model/all-section.store';
import { groupThreadsByEval } from '../model/all-threads-view';
import { useArchiveView } from '../model/archive-view.store';
import { threadDepartments, useActorDepartments } from '../model/department-lookup';
import { useEvalsFilter } from '../model/evals-filter.store';
import { foldStats, threadActivity } from '../model/row-status';
import { matchesSectionSearch, useSectionSearchStore } from '../model/section-search.store';
import { isThreadActive, sortThreadsByActivity } from '../model/thread-order';
import {
  type ConversationDepartment,
  ConversationRow,
  type ConversationRowOptions,
} from './conversations-row';
import { EvalFoldCard } from './eval-fold-card';
import { KindDisplayMenu } from './kind-display-menu';
import { SectionSearchEmpty } from './section-search';
import { SidebarEmpty } from './sidebar-empty';
import { SidebarGroupHeader } from './sidebar-group-header';

interface EvalThreadsSectionProps {
  benches: readonly EvalBenchSummary[];
  activeThreadId: string | null;
  onSelectDone: () => void;
}

export function EvalThreadsSection({
  benches,
  activeThreadId,
  onSelectDone,
}: EvalThreadsSectionProps) {
  const orgId = useOrgId() ?? '';
  const storedThreads = useThreadStore(
    useShallow((state) =>
      orgId
        ? state.items.filter(
            (item) => item.orgId === orgId && item.origin === 'eval' && item.kind !== 'workflow',
          )
        : [],
    ),
  );
  const departments = useDepartmentStore(
    useShallow((state) => (orgId ? state.items.filter((item) => item.orgId === orgId) : [])),
  );
  const actorDepartments = useActorDepartments();
  const viewerActorId = useThreadStore((state) => state.viewerActorId);
  const runningIds = useSessionStore(useShallow((state) => Object.keys(state.activeRuns)));
  const waitingIds = new Set(useWaitingThreads(orgId ? [orgId] : []).map((thread) => thread.id));
  const archivedView = useArchiveView((state) => state.view) === 'archived';
  const expanded = useEvalsFilter((state) => state.threadsExpanded);
  const toggleExpanded = useEvalsFilter((state) => state.toggleThreadsExpanded);
  const displayMode = useAllSection((state) => state.displayModes.evals);
  const expandedEvals = useAllSection((state) => state.expandedAgents);
  const toggleEvalExpanded = useAllSection((state) => state.toggleAgentExpanded);
  const query = useSectionSearchStore((state) => state.queries.evals);
  const setQuery = useSectionSearchStore((state) => state.setQuery);
  const archivedThreadsQuery = useQuery({
    ...deskThreadsQuery(orgId, { includeArchived: true, categories: ['evals'] }),
    enabled: Boolean(orgId) && archivedView && expanded,
  });
  const threadsFetching = useIsFetching({ queryKey: [DESK_QUERY_KEY, 'threads', orgId] }) > 0;
  const threads = useMemo(() => {
    if (!archivedView) {
      return storedThreads.filter((thread) => (thread.archivedAt ?? null) === null);
    }
    const archivedBenchIds = new Set(
      benches.filter((bench) => (bench.archivedAt ?? null) !== null).map((bench) => bench.id),
    );
    return (archivedThreadsQuery.data ?? [])
      .filter(
        (summary) =>
          summary.origin === 'eval' &&
          summary.kind !== 'workflow' &&
          ((summary.archivedAt ?? null) !== null ||
            (summary.evalBenchId !== undefined && archivedBenchIds.has(summary.evalBenchId))),
      )
      .map(toClientThread);
  }, [archivedThreadsQuery.data, archivedView, benches, storedThreads]);
  const benchById = new Map(benches.map((bench) => [bench.id, bench] as const));
  const benchTitleOf = (thread: Thread): string | undefined =>
    (thread.evalBenchId ? benchById.get(thread.evalBenchId)?.title : undefined) ??
    thread.evalBenchTitle;
  const searchActive = isSearchableQuery(query);
  const matchingThreads = threads.filter((thread) =>
    matchesSectionSearch(query, thread.title, benchTitleOf(thread)),
  );
  const isActive = (thread: Thread): boolean =>
    isThreadActive(thread, runningIds) || waitingIds.has(thread.id);
  const matchingActive = archivedView
    ? []
    : matchingThreads.filter((thread) => (thread.archivedAt ?? null) === null);
  const matchingArchived = archivedView ? matchingThreads : [];
  const visible = sortThreadsByActivity(matchingActive, isActive);
  const archivedVisible = sortThreadsByActivity(matchingArchived, isActive);
  const shownThreads = archivedView ? archivedVisible : visible;
  const hasUnread = shownThreads.some((thread) => thread.unread && thread.mutedAt == null);
  const departmentById = new Map(departments.map((department) => [department.id, department]));
  const departmentsOf = (thread: Thread): ConversationDepartment[] =>
    threadDepartments(thread, actorDepartments)
      .map((id) => departmentById.get(id))
      .filter((department): department is Department => department !== undefined)
      .map((department) => ({ id: department.id, name: department.name }));
  const activityOf = (thread: Thread) =>
    threadActivity(thread, runningIds.includes(thread.id), waitingIds.has(thread.id));
  const renderRow = (thread: Thread, options: ConversationRowOptions = {}) => (
    <ConversationRow
      key={thread.id}
      thread={thread}
      viewerActorId={viewerActorId}
      selected={activeThreadId === thread.id}
      onSelectDone={onSelectDone}
      departments={departmentsOf(thread)}
      dimmedAvatar={options.dimmedAvatar}
      showAgentName={options.showAgentName}
    />
  );
  let listContent: ReactNode;
  const loadingThreads =
    (threadsFetching && threads.length === 0) ||
    (archivedView && archivedThreadsQuery.isPending && expanded);
  if (loadingThreads) {
    listContent = (
      <div className="flex flex-col gap-1 px-1" data-testid="eval-threads-loading">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-full" />
      </div>
    );
  } else if (searchActive && threads.length > 0 && matchingThreads.length === 0) {
    listContent = (
      <SectionSearchEmpty
        onClear={() => setQuery('evals', '')}
        testId="eval-threads-search-empty"
      />
    );
  } else if (threads.length === 0) {
    listContent = (
      <SidebarEmpty
        title={archivedView ? 'No archived experiment threads' : 'No experiment threads'}
        hint={
          archivedView
            ? 'Archived experiment threads are kept here.'
            : 'A thread appears when an experiment starts running.'
        }
        testId={archivedView ? 'eval-threads-archived-empty' : 'eval-threads-empty'}
      />
    );
  } else if (displayMode === 'flat') {
    listContent = shownThreads.map((thread) => renderRow(thread, { showAgentName: true }));
  } else {
    listContent = groupThreadsByEval(shownThreads).map((group) => {
      const bench = group.evalBenchId ? benchById.get(group.evalBenchId) : undefined;
      const key = `evals:${group.evalBenchId ?? group.evalBenchTitle ?? 'unknown'}`;
      return (
        <EvalFoldCard
          key={key}
          evalBenchId={group.evalBenchId}
          title={bench?.title ?? group.evalBenchTitle ?? 'Eval'}
          stats={foldStats(group.threads.map(activityOf))}
          unread={group.threads.some((thread) => thread.unread && thread.mutedAt == null)}
          expanded={expandedEvals.includes(key)}
          onToggle={() => toggleEvalExpanded(key)}
        >
          {group.threads.map((thread) => renderRow(thread, { showAgentName: true }))}
        </EvalFoldCard>
      );
    });
  }
  return (
    <div className="flex min-w-0 flex-col gap-0.5" data-testid="eval-threads-section">
      <SidebarGroupHeader
        expanded={expanded}
        onToggle={toggleExpanded}
        icon={<MessageSquareIcon />}
        label="Experiment threads"
        count={shownThreads.length > 0 ? shownThreads.length : undefined}
        unread={hasUnread && !expanded}
        toggleTestId="eval-threads-toggle"
        actions={<KindDisplayMenu kind="evals" testId="eval-threads-display" />}
      />
      {expanded ? (
        <div className="flex flex-col gap-2" data-testid="eval-threads-list">
          <div className="flex flex-col gap-0.5">{listContent}</div>
        </div>
      ) : null}
    </div>
  );
}
