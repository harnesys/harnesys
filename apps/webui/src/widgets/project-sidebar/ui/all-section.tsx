import { useQuery } from '@tanstack/react-query';
import { FilterIcon, MessageSquareIcon } from 'lucide-react';
import { type ReactNode, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAgentStore } from '@/entities/agent';
import { useDepartmentStore } from '@/entities/department';
import { useIssueBoardStore, useIssueStore } from '@/entities/issue';
import { useSessionStore } from '@/entities/session';
import { type Thread, toClientThread, useThreadStore } from '@/entities/thread';
import { openCreateChatDialog } from '@/features/create-chat';
import { deskThreadsQuery, deskWorkflowThreadsQuery, useWaitingThreads } from '@/features/desk';
import { useOrgId } from '@/shared/config/location';
import { useAllSection } from '../model/all-section.store';
import {
  ALL_SCOPE_MINE,
  ALL_SCOPE_ORG,
  type AllKindGroup,
  allThreadsView,
  displayModeForKind,
  threadAgentId,
} from '../model/all-threads-view';
import { threadDepartments, useActorDepartments } from '../model/department-lookup';
import { createIssueThreadFilter } from '../model/issue-thread-filter';
import { useIssueThreadsFilter } from '../model/issue-threads-filter.store';
import { type RowActivity, threadActivity } from '../model/row-status';
import { useOpenThread } from '../model/thread-actions';
import { isThreadActive } from '../model/thread-order';
import { AllKindSection } from './all-kind-section';
import { AllSectionSkeleton } from './all-section-skeleton';
import { AllSectionToolbar } from './all-section-toolbar';
import { ArchivedSidebarSection } from './archived-sidebar-section';
import { ConversationRow, type ConversationRowOptions } from './conversations-row';
import { SidebarEmpty } from './sidebar-empty';

interface AllSectionProps {
  activeThreadId: string | null;
  onSelectDone: () => void;
  loading?: boolean;
}

export function AllSection({ activeThreadId, onSelectDone, loading = false }: AllSectionProps) {
  const orgId = useOrgId() ?? '';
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
  const issues = useIssueStore((state) => state.items);
  const boards = useIssueBoardStore((state) => state.boards);
  const viewerActorId = useThreadStore((state) => state.viewerActorId);
  const actorDepartments = useActorDepartments();
  const runningIds = useSessionStore(useShallow((state) => Object.keys(state.activeRuns)));
  const waitingIds = new Set(useWaitingThreads(orgId ? [orgId] : []).map((thread) => thread.id));
  const unitScopes = useAllSection((state) => state.unitScopes);
  const views = useAllSection((state) => state.views);
  const query = useAllSection((state) => state.query);
  const kindOrder = useAllSection((state) => state.kindOrder);
  const hiddenKinds = useAllSection((state) => state.hiddenKinds);
  const showArchived = useAllSection((state) => state.showArchived);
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
      showArchived: state.showArchived,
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
  const archivedThreadsQuery = useQuery({
    ...deskThreadsQuery(orgId, true),
    enabled: Boolean(orgId) && showArchived,
  });
  const workflowThreadsQuery = useQuery({
    ...deskWorkflowThreadsQuery(orgId),
    enabled: Boolean(orgId) && showWorkflows,
  });
  const threads = useMemo(() => {
    const workflowThreads = showWorkflows
      ? (workflowThreadsQuery.data ?? []).map(toClientThread)
      : [];
    if (!showArchived) {
      return workflowThreads.length === 0 ? storedThreads : [...storedThreads, ...workflowThreads];
    }
    const byId = new Map(storedThreads.map((thread) => [thread.id, thread] as const));
    for (const summary of archivedThreadsQuery.data ?? []) {
      if (summary.kind !== 'workflow' && !byId.has(summary.id)) {
        byId.set(summary.id, toClientThread(summary));
      }
    }
    for (const thread of workflowThreads) {
      if (!byId.has(thread.id)) {
        byId.set(thread.id, thread);
      }
    }
    return [...byId.values()];
  }, [
    archivedThreadsQuery.data,
    showArchived,
    showWorkflows,
    workflowThreadsQuery.data,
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
    state: issueFilterState,
    activeBoardId: null,
    isActive,
  });
  const issueThreadVisible = (thread: Thread): boolean =>
    issueFilter.matches(thread) && (showFinished || !issueFilter.finishedIds.has(thread.id));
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
    showArchived,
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
      departments={[]}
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
  };
  let content: ReactNode;
  if (loading) {
    content = <AllSectionSkeleton />;
  } else if (threads.length === 0) {
    content = (
      <div className="px-1">
        <SidebarEmpty
          title="No conversations"
          hint="Start a chat with a teammate or an agent."
          icon={MessageSquareIcon}
          actionLabel="New chat"
          onAction={startChat}
          testId="all-empty"
        />
      </div>
    );
  } else if (view.total + view.archivedTotal === 0) {
    content = (
      <div className="flex flex-col gap-0.5 px-1">
        <SidebarEmpty
          title="Nothing matches"
          hint="Adjust the unit, section, state, or search filters."
          icon={FilterIcon}
          testId="all-no-match"
        />
        <button
          type="button"
          className="rounded-md px-1.5 py-0.5 text-left text-[11px] text-muted-foreground transition-colors hover:bg-sidebar-accent/70 hover:text-foreground"
          data-testid="all-reset"
          onClick={resetAll}
        >
          Reset filters
        </button>
      </div>
    );
  } else {
    content = (
      <>
        {view.kindGroups.map((group) => renderKind(group))}
        <ArchivedSidebarSection count={view.archivedTotal} testId="all-archived-section" nested>
          {view.archivedKindGroups.map((group) => renderKind(group, true))}
        </ArchivedSidebarSection>
      </>
    );
  }
  return (
    <div className="flex flex-col gap-2 pb-1" data-testid="all-section">
      <AllSectionToolbar />
      {content}
    </div>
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
