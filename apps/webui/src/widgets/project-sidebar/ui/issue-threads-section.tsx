import type { IssueBoardRecord } from '@harnesys/studio-shared';
import { useIsFetching, useQuery } from '@tanstack/react-query';
import { FilterIcon, MessageSquareIcon } from 'lucide-react';
import { type ReactNode, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAgentStore } from '@/entities/agent';
import { type Department, useDepartmentStore } from '@/entities/department';
import { useIssueStore } from '@/entities/issue';
import { useSessionStore } from '@/entities/session';
import { type Thread, toClientThread, useThreadStore } from '@/entities/thread';
import {
  DESK_QUERY_KEY,
  deskIssuesQuery,
  deskThreadsQuery,
  useWaitingThreads,
} from '@/features/desk';
import { useOrgId } from '@/shared/config/location';
import { isSearchableQuery } from '@/shared/lib/searchable-query';
import { Skeleton } from '@/shared/ui/skeleton';
import { useAllSection } from '../model/all-section.store';
import { groupThreadsByAgent, groupThreadsByIssue } from '../model/all-threads-view';
import { useArchiveView } from '../model/archive-view.store';
import { threadDepartments, useActorDepartments } from '../model/department-lookup';
import { useIssueThreadsFilter } from '../model/issue-threads-filter.store';
import { issueThreadsView } from '../model/issue-threads-view';
import { foldStats, threadActivity } from '../model/row-status';
import { matchesSectionSearch, useSectionSearchStore } from '../model/section-search.store';
import { useIssueThreadQueryOptions } from '../model/thread-load-scope';
import { isThreadActive } from '../model/thread-order';
import { AgentFoldCard } from './agent-fold-card';
import {
  type ConversationDepartment,
  ConversationRow,
  type ConversationRowOptions,
} from './conversations-row';
import { IssueFoldCard } from './issue-fold-card';
import { IssueThreadsFilterMenu } from './issue-threads-filter-menu';
import { KindDisplayMenu } from './kind-display-menu';
import { SectionSearchEmpty } from './section-search';
import { SidebarEmpty } from './sidebar-empty';
import { SidebarGroupHeader } from './sidebar-group-header';

interface IssueThreadsSectionProps {
  boards: readonly IssueBoardRecord[];
  activeBoardId: string | null;
  activeThreadId: string | null;
  onSelectDone: () => void;
}

export function IssueThreadsSection({
  boards,
  activeBoardId,
  activeThreadId,
  onSelectDone,
}: IssueThreadsSectionProps) {
  const orgId = useOrgId() ?? '';
  const archivedView = useArchiveView((state) => state.view) === 'archived';
  const storedIssues = useIssueStore((state) => state.items);
  const archivedIssuesQuery = useQuery({
    ...deskIssuesQuery(orgId, true),
    enabled: Boolean(orgId) && archivedView,
  });
  const issues = archivedView ? (archivedIssuesQuery.data ?? storedIssues) : storedIssues;
  const storedThreads = useThreadStore(
    useShallow((state) =>
      orgId
        ? state.items.filter(
            (item) => item.orgId === orgId && item.kind === 'issue' && item.issueId != null,
          )
        : [],
    ),
  );
  const agents = useAgentStore(
    useShallow((state) => (orgId ? state.items.filter((item) => item.orgId === orgId) : [])),
  );
  const departments = useDepartmentStore(
    useShallow((state) => (orgId ? state.items.filter((item) => item.orgId === orgId) : [])),
  );
  const actorDepartments = useActorDepartments();
  const viewerActorId = useThreadStore((state) => state.viewerActorId);
  const runningIds = useSessionStore(useShallow((state) => Object.keys(state.activeRuns)));
  const waitingIds = new Set(useWaitingThreads(orgId ? [orgId] : []).map((thread) => thread.id));
  const boardScope = useIssueThreadsFilter((state) => state.boardScope);
  const hiddenStatuses = useIssueThreadsFilter((state) => state.hiddenStatuses);
  const onlyActive = useIssueThreadsFilter((state) => state.onlyActive);
  const showFinished = useIssueThreadsFilter((state) => state.showFinished);
  const expanded = useIssueThreadsFilter((state) => state.expanded);
  const displayMode = useAllSection((state) => state.displayModes.issues);
  const expandedAgents = useAllSection((state) => state.expandedAgents);
  const expandedIssues = useAllSection((state) => state.expandedIssues);
  const toggleShowFinished = useIssueThreadsFilter((state) => state.toggleShowFinished);
  const toggleExpanded = useIssueThreadsFilter((state) => state.toggleExpanded);
  const toggleAgentExpanded = useAllSection((state) => state.toggleAgentExpanded);
  const toggleIssueExpanded = useAllSection((state) => state.toggleIssueExpanded);
  const reset = useIssueThreadsFilter((state) => state.reset);
  const query = useSectionSearchStore((state) => state.queries.issues);
  const setQuery = useSectionSearchStore((state) => state.setQuery);
  const archivedIssueOptions = useIssueThreadQueryOptions(activeBoardId, true);
  const archivedThreadsQuery = useQuery({
    ...deskThreadsQuery(orgId, {
      includeArchived: true,
      categories: ['issues'],
      ...archivedIssueOptions,
    }),
    enabled: Boolean(orgId) && archivedView && expanded,
  });
  const threadsFetching = useIsFetching({ queryKey: [DESK_QUERY_KEY, 'threads', orgId] }) > 0;
  const threads = useMemo(() => {
    if (!archivedView) {
      return storedThreads.filter((thread) => (thread.archivedAt ?? null) === null);
    }
    return (archivedThreadsQuery.data ?? [])
      .filter((summary) => summary.kind === 'issue' && summary.issueId != null)
      .map(toClientThread);
  }, [archivedThreadsQuery.data, archivedView, storedThreads]);
  const issueById = new Map(issues.map((issue) => [issue.id, issue]));
  const matchingThreads = threads.filter((thread) =>
    matchesSectionSearch(
      query,
      thread.title,
      thread.issueId ? issueById.get(thread.issueId)?.title : undefined,
    ),
  );
  const searchActive = isSearchableQuery(query);
  const isActive = (thread: Thread): boolean =>
    isThreadActive(thread, runningIds) || waitingIds.has(thread.id);
  const view = issueThreadsView({
    threads: matchingThreads,
    issues,
    boards,
    state: { boardScope, hiddenStatuses, onlyActive, archivedView },
    activeBoardId,
    activeThreadId,
    showFinished: archivedView ? true : showFinished,
    isActive,
  });
  const { boardId, total, visible, archivedVisible, finishedShown, hiddenFinished } = view;
  const shownThreads = archivedView ? archivedVisible : visible;
  const hasUnread = shownThreads.some((thread) => thread.unread && thread.mutedAt == null);
  const departmentById = new Map(departments.map((department) => [department.id, department]));
  const agentById = new Map(agents.map((agent) => [agent.id, agent]));
  const boardById = new Map(boards.map((board) => [board.id, board]));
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
      <div className="flex flex-col gap-1 px-1" data-testid="issue-threads-loading">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-full" />
      </div>
    );
  } else if (searchActive && threads.length > 0 && matchingThreads.length === 0) {
    listContent = (
      <SectionSearchEmpty
        onClear={() => setQuery('issues', '')}
        testId="issue-threads-search-empty"
      />
    );
  } else if (total === 0) {
    let emptyHint = 'A thread appears when an issue starts working.';
    if (archivedView) {
      emptyHint = 'Archived issue threads are kept here.';
    } else if (boardId) {
      emptyHint = 'A thread appears when an issue on this board starts working.';
    }
    listContent = (
      <SidebarEmpty
        icon={MessageSquareIcon}
        title={archivedView ? 'No archived issue threads' : 'No issue threads'}
        hint={emptyHint}
        testId={archivedView ? 'issue-threads-archived-empty' : 'issue-threads-empty'}
      />
    );
  } else if (shownThreads.length === 0) {
    listContent = (
      <div className="flex flex-col gap-0.5">
        <SidebarEmpty
          icon={FilterIcon}
          title="Nothing matches"
          hint="Adjust the board scope or thread filter."
          testId="issue-threads-no-match"
        />
        <button
          type="button"
          className="rounded-md px-1.5 py-0.5 text-left text-[11px] text-muted-foreground transition-colors hover:bg-sidebar-accent/70 hover:text-foreground"
          data-testid="issue-threads-reset"
          onClick={reset}
        >
          Reset
        </button>
      </div>
    );
  } else if (displayMode === 'flat') {
    listContent = shownThreads.map((thread) => renderRow(thread, { showAgentName: true }));
  } else if (displayMode === 'issue') {
    listContent = groupThreadsByIssue(shownThreads).map((group) => {
      const issue = group.issueId ? issueById.get(group.issueId) : undefined;
      if (!group.issueId || !issue) {
        return group.threads.map((thread) => renderRow(thread));
      }
      const key = `issues:${issue.id}`;
      return (
        <IssueFoldCard
          key={key}
          issue={issue}
          board={boardById.get(issue.boardId) ?? null}
          stats={foldStats(group.threads.map(activityOf))}
          unread={group.threads.some((thread) => thread.unread && thread.mutedAt == null)}
          expanded={expandedIssues.includes(key)}
          onToggle={() => toggleIssueExpanded(key)}
        >
          {group.threads.map((thread) => renderRow(thread, { dimmedAvatar: true }))}
        </IssueFoldCard>
      );
    });
  } else {
    listContent = groupThreadsByAgent(shownThreads).map((group) => {
      const agent = group.agentId ? agentById.get(group.agentId) : undefined;
      if (!agent) {
        return group.threads.map((thread) => renderRow(thread));
      }
      const key = `issues:${agent.id}`;
      return (
        <AgentFoldCard
          key={key}
          agent={agent}
          unitName={
            agent.departmentId ? (departmentById.get(agent.departmentId)?.name ?? null) : null
          }
          stats={foldStats(group.threads.map(activityOf))}
          unread={group.threads.some((thread) => thread.unread && thread.mutedAt == null)}
          expanded={expandedAgents.includes(key)}
          onToggle={() => toggleAgentExpanded(key)}
        >
          {group.threads.map((thread) => renderRow(thread, { dimmedAvatar: true }))}
        </AgentFoldCard>
      );
    });
  }
  return (
    <div className="flex min-w-0 flex-col gap-0.5" data-testid="issue-threads-section">
      <SidebarGroupHeader
        expanded={expanded}
        onToggle={toggleExpanded}
        icon={<MessageSquareIcon />}
        label="Issue threads"
        count={shownThreads.length > 0 ? shownThreads.length : undefined}
        unread={hasUnread && !expanded}
        toggleTestId="issue-threads-toggle"
        actions={
          <>
            <IssueThreadsFilterMenu
              allowCurrentBoard
              boards={boards}
              loading={threadsFetching}
              testId="issue-threads-filter"
            />
            <KindDisplayMenu kind="issues" testId="issue-threads-display" />
          </>
        }
      />
      {expanded ? (
        <div className="flex flex-col gap-2" data-testid="issue-threads-list">
          <div className="flex flex-col gap-0.5">{listContent}</div>
          {!archivedView && hiddenFinished > 0 ? (
            <button
              type="button"
              className="rounded-md px-1.5 py-0.5 text-left text-[11px] text-muted-foreground transition-colors hover:bg-sidebar-accent/70 hover:text-foreground"
              data-testid="issue-threads-show-finished-hidden"
              onClick={toggleShowFinished}
            >
              {hiddenFinished} finished hidden
            </button>
          ) : null}
          {!archivedView && showFinished && finishedShown > 0 ? (
            <button
              type="button"
              className="rounded-md px-1.5 py-0.5 text-left text-[11px] text-muted-foreground transition-colors hover:bg-sidebar-accent/70 hover:text-foreground"
              data-testid="issue-threads-hide-finished"
              onClick={toggleShowFinished}
            >
              Hide finished
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
