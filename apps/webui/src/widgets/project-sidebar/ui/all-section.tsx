import { useQuery } from '@tanstack/react-query';
import { MessageSquareIcon } from 'lucide-react';
import { type ReactNode, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAgentStore } from '@/entities/agent';
import { useDepartmentStore } from '@/entities/department';
import { useIssueBoardStore, useIssueStore } from '@/entities/issue';
import { useSessionStore } from '@/entities/session';
import { type Thread, toClientThread, useThreadStore } from '@/entities/thread';
import { openCreateChatDialog } from '@/features/create-chat';
import {
  deskBoardsQuery,
  deskIssuesQuery,
  deskThreadsQuery,
  deskWorkflowThreadsQuery,
  useWaitingThreads,
} from '@/features/desk';
import { useOrgId, useStudioLocation } from '@/shared/config/location';
import { useAllSection } from '../model/all-section.store';
import {
  ALL_SCOPE_MINE,
  ALL_SCOPE_ORG,
  ALL_THREAD_KINDS,
  type AllKindGroup,
  allThreadsView,
  displayModeForKind,
  threadAgentId,
} from '../model/all-threads-view';
import { matchesArchiveView, useArchiveView } from '../model/archive-view.store';
import { combineSectionThreads } from '../model/combine-section-threads';
import { threadDepartments, useActorDepartments } from '../model/department-lookup';
import { createIssueThreadFilter } from '../model/issue-thread-filter';
import { useIssueThreadsFilter } from '../model/issue-threads-filter.store';
import { type RowActivity, threadActivity } from '../model/row-status';
import { useSectionSearchStore } from '../model/section-search.store';
import { useOpenThread } from '../model/thread-actions';
import { useIssueThreadQueryOptions } from '../model/thread-load-scope';
import { isThreadActive } from '../model/thread-order';
import { AllKindSection } from './all-kind-section';
import { AllSectionSkeleton } from './all-section-skeleton';
import { AllSectionToolbar } from './all-section-toolbar';
import {
  type ConversationDepartment,
  ConversationRow,
  type ConversationRowOptions,
} from './conversations-row';
import { SidebarCategory } from './sidebar-category';
import { SidebarEmpty } from './sidebar-empty';
import { SidebarNoMatches } from './sidebar-no-matches';

interface AllSectionProps {
  activeThreadId: string | null;
  onSelectDone: () => void;
  loading?: boolean;
}

const EMPTY_DEPARTMENTS: readonly ConversationDepartment[] = [];

export function AllSection({ activeThreadId, onSelectDone, loading = false }: AllSectionProps) {
  const orgId = useOrgId() ?? '';
  const { focus } = useStudioLocation();
  const activeBoardId = focus.kind === 'board' ? focus.boardId : null;
  const archiveView = useArchiveView((state) => state.view);
  const archivedView = archiveView === 'archived';
  const storedThreads = useThreadStore(
    useShallow((state) =>
      orgId ? state.items.filter((item) => item.orgId === orgId && item.kind !== 'workflow') : [],
    ),
  );
  const agents = useAgentStore(
    useShallow((state) => (orgId ? state.items.filter((item) => item.orgId === orgId) : [])),
  );
  const departments = useDepartmentStore(
    useShallow((state) =>
      orgId
        ? state.items
            .filter((item) => item.orgId === orgId)
            .sort((a, b) => a.name.localeCompare(b.name))
        : [],
    ),
  );
  const storedIssues = useIssueStore((state) => state.items);
  const storedBoards = useIssueBoardStore((state) => state.boards);
  const viewerActorId = useThreadStore((state) => state.viewerActorId);
  const actorDepartments = useActorDepartments();
  const runningIds = useSessionStore(useShallow((state) => Object.keys(state.activeRuns)));
  const waitingIds = new Set(useWaitingThreads(orgId ? [orgId] : []).map((thread) => thread.id));
  const unitScopes = useAllSection((state) => state.unitScopes);
  const views = useAllSection((state) => state.views);
  const query = useSectionSearchStore((state) => state.queries.threads);
  const setQuery = useSectionSearchStore((state) => state.setQuery);
  const kindOrder = useAllSection((state) => state.kindOrder);
  const hiddenKinds = useAllSection((state) => state.hiddenKinds);
  const collapsedKinds = useAllSection((state) => state.collapsedKinds);
  const archivedCollapsedKinds = useAllSection((state) => state.archivedCollapsedKinds);
  const expandedAgents = useAllSection((state) => state.expandedAgents);
  const expandedIssues = useAllSection((state) => state.expandedIssues);
  const displayModes = useAllSection((state) => state.displayModes);
  const archivedDisplayModes = useAllSection((state) => state.archivedDisplayModes);
  const flatSort = useAllSection((state) => state.flatSort);
  const issueFilterState = useIssueThreadsFilter(
    useShallow((state) => ({
      boardScope: state.boardScope,
      hiddenStatuses: state.hiddenStatuses,
      onlyActive: state.onlyActive,
    })),
  );
  const showFinished = useIssueThreadsFilter((state) => state.showFinished);
  const toggleKindCollapsed = useAllSection((state) => state.toggleKindCollapsed);
  const toggleArchivedKindCollapsed = useAllSection((state) => state.toggleArchivedKindCollapsed);
  const toggleAgentExpanded = useAllSection((state) => state.toggleAgentExpanded);
  const toggleIssueExpanded = useAllSection((state) => state.toggleIssueExpanded);
  const resetFilters = useAllSection((state) => state.resetFilters);
  const resetSections = useAllSection((state) => state.resetSections);
  const startChat = useStartChat();
  const showWorkflows = !hiddenKinds.includes('workflows');
  const visibleCategories = ALL_THREAD_KINDS.filter(
    (kind) => kind !== 'workflows' && !hiddenKinds.includes(kind),
  );
  const showIssues = visibleCategories.includes('issues');
  const archivedIssueOptions = useIssueThreadQueryOptions(activeBoardId, true);
  const archivedIssuesQuery = useQuery({
    ...deskIssuesQuery(orgId, true),
    enabled: Boolean(orgId) && archivedView && showIssues,
  });
  const archivedBoardsQuery = useQuery({
    ...deskBoardsQuery(orgId, true),
    enabled: Boolean(orgId) && archivedView && showIssues,
  });
  const archivedThreadsQuery = useQuery({
    ...deskThreadsQuery(orgId, {
      includeArchived: true,
      categories: visibleCategories,
      ...(showIssues ? archivedIssueOptions : {}),
    }),
    enabled: Boolean(orgId) && archivedView && visibleCategories.length > 0,
  });
  const activeWorkflowThreadsQuery = useQuery({
    ...deskWorkflowThreadsQuery(orgId),
    enabled: Boolean(orgId) && showWorkflows && !archivedView,
  });
  const archivedWorkflowThreadsQuery = useQuery({
    ...deskWorkflowThreadsQuery(orgId, true),
    enabled: Boolean(orgId) && showWorkflows && archivedView,
  });
  const issues = archivedView ? (archivedIssuesQuery.data ?? []) : storedIssues;
  const boards = archivedView ? (archivedBoardsQuery.data ?? []) : storedBoards;
  const threads = useMemo(() => {
    const workflowSummaries = archivedView
      ? (archivedWorkflowThreadsQuery.data ?? [])
      : (activeWorkflowThreadsQuery.data ?? []);
    const workflowThreads = showWorkflows
      ? workflowSummaries
          .map(toClientThread)
          .filter((thread) => matchesArchiveView(archiveView, (thread.archivedAt ?? null) !== null))
      : [];
    const archivedThreads = archivedView
      ? (archivedThreadsQuery.data ?? [])
          .filter((summary) => summary.kind !== 'workflow')
          .map(toClientThread)
      : [];
    return combineSectionThreads({
      stored: storedThreads.filter((thread) => (thread.archivedAt ?? null) === null),
      archived: archivedThreads,
      workflows: workflowThreads,
      archivedView,
    });
  }, [
    activeWorkflowThreadsQuery.data,
    archiveView,
    archivedThreadsQuery.data,
    archivedView,
    archivedWorkflowThreadsQuery.data,
    showWorkflows,
    storedThreads,
  ]);
  const agentById = new Map(agents.map((agent) => [agent.id, agent]));
  const departmentById = new Map(departments.map((department) => [department.id, department]));
  const issueById = new Map(issues.map((issue) => [issue.id, issue]));
  const boardById = new Map(boards.map((board) => [board.id, board]));
  const effectiveScopes = unitScopes.filter(
    (scope) => scope === ALL_SCOPE_ORG || scope === ALL_SCOPE_MINE || departmentById.has(scope),
  );
  const scopes = effectiveScopes.length > 0 ? effectiveScopes : [ALL_SCOPE_ORG];
  const departmentsOf = (thread: Thread): string[] => threadDepartments(thread, actorDepartments);
  const isActive = (thread: Thread): boolean =>
    isThreadActive(thread, runningIds) || waitingIds.has(thread.id);
  const activityOf = (thread: Thread): RowActivity | null =>
    threadActivity(thread, runningIds.includes(thread.id), waitingIds.has(thread.id));
  const issueFilter = createIssueThreadFilter({
    threads,
    issues,
    boards,
    state: { ...issueFilterState, archivedView },
    activeBoardId,
    isActive,
  });
  const issueThreadVisible = (thread: Thread): boolean =>
    issueFilter.matches(thread) &&
    (archivedView || showFinished || !issueFilter.finishedIds.has(thread.id));
  const isArchivedThread = (thread: Thread): boolean =>
    (thread.archivedAt ?? null) !== null ||
    (thread.issueId ? (issueById.get(thread.issueId)?.archivedAt ?? null) !== null : false);
  const view = allThreadsView({
    threads,
    viewerActorId,
    departmentsOf,
    unitScopes: scopes,
    views,
    query,
    kindOrder,
    hiddenKinds,
    archivedView,
    isArchived: isArchivedThread,
    isActive,
    displayModes,
    archivedDisplayModes,
    flatSort,
    agentNameOf: (thread) => {
      const agentId = threadAgentId(thread);
      return agentId ? (agentById.get(agentId)?.name ?? null) : null;
    },
    issueThreadVisible,
  });
  const renderRow = (thread: Thread, options: ConversationRowOptions = {}) => (
    <ConversationRow
      key={thread.id}
      thread={thread}
      viewerActorId={viewerActorId}
      selected={activeThreadId === thread.id}
      onSelectDone={onSelectDone}
      departments={EMPTY_DEPARTMENTS}
      dimmedAvatar={options.dimmedAvatar}
      showAgentName={options.showAgentName}
    />
  );
  const renderKind = (group: AllKindGroup, archived = false) => (
    <AllKindSection
      key={group.kind}
      group={group}
      collapsed={
        archived ? archivedCollapsedKinds.includes(group.kind) : collapsedKinds.includes(group.kind)
      }
      mode={displayModeForKind(group.kind, archived ? archivedDisplayModes : displayModes)}
      onToggle={() =>
        archived ? toggleArchivedKindCollapsed(group.kind) : toggleKindCollapsed(group.kind)
      }
      renderRow={renderRow}
      agentById={agentById}
      departmentById={departmentById}
      issueById={issueById}
      boardById={boardById}
      boards={boards}
      expandedAgents={expandedAgents}
      expandedIssues={expandedIssues}
      onToggleAgent={toggleAgentExpanded}
      onToggleIssue={toggleIssueExpanded}
      activityOf={activityOf}
      scope={archived ? 'archived' : 'active'}
    />
  );
  const resetAll = () => {
    resetFilters();
    resetSections();
    setQuery('threads', '');
  };
  let content: ReactNode;
  if (loading) {
    content = <AllSectionSkeleton />;
  } else if (threads.length === 0) {
    content = (
      <div className="px-1">
        {archivedView ? (
          <SidebarEmpty
            title="No archived threads"
            hint="Archived conversations are kept here."
            icon={MessageSquareIcon}
            testId="all-archived-empty"
          />
        ) : (
          <SidebarEmpty
            title="No conversations"
            hint="Start a chat with a teammate or an agent."
            icon={MessageSquareIcon}
            actionLabel="New chat"
            onAction={startChat}
            testId="all-empty"
          />
        )}
      </div>
    );
  } else if (view.total + view.archivedTotal === 0) {
    content = (
      <div className="px-1">
        <SidebarNoMatches
          hint="Adjust the unit, section, state, or search filters."
          onReset={resetAll}
          testId="all-no-match"
          resetTestId="all-reset"
        />
      </div>
    );
  } else if (archivedView) {
    content = view.archivedKindGroups.map((group) => renderKind(group, true));
  } else {
    content = view.kindGroups.map((group) => renderKind(group));
  }
  return (
    <SidebarCategory testId="all-section">
      <AllSectionToolbar />
      {content}
    </SidebarCategory>
  );
}

export function useStartChat(): () => void {
  const openThread = useOpenThread();
  return () => {
    void openCreateChatDialog().then((threadId) => {
      const thread = threadId ? useThreadStore.getState().byId(threadId) : null;
      if (thread) {
        openThread(thread);
      }
    });
  };
}
