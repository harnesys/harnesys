import type { IssueBoardRecord } from '@harnesys/studio-shared';
import { ChevronRightIcon, FilterIcon, MessageSquareIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAgentStore } from '@/entities/agent';
import { type Department, useDepartmentStore } from '@/entities/department';
import { useIssueStore } from '@/entities/issue';
import { useSessionStore } from '@/entities/session';
import { type Thread, useThreadStore } from '@/entities/thread';
import { useWaitingThreads } from '@/features/desk';
import { useOrgId } from '@/shared/config/location';
import { isSearchableQuery } from '@/shared/lib/searchable-query';
import { cn } from '@/shared/lib/utils';
import { useAllSection } from '../model/all-section.store';
import { groupThreadsByAgent, groupThreadsByIssue } from '../model/all-threads-view';
import { threadDepartments, useActorDepartments } from '../model/department-lookup';
import { useIssueThreadsFilter } from '../model/issue-threads-filter.store';
import { issueThreadsView } from '../model/issue-threads-view';
import { foldStats, threadActivity } from '../model/row-status';
import { matchesSectionSearch, useSectionSearchStore } from '../model/section-search.store';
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
import { UnreadDot } from './unread-dot';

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
  const issues = useIssueStore((state) => state.items);
  const threads = useThreadStore(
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
  const showArchived = useIssueThreadsFilter((state) => state.showArchived);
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
  if (boards.length === 0) {
    return null;
  }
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
    state: { boardScope, hiddenStatuses, onlyActive, showArchived },
    activeBoardId,
    activeThreadId,
    showFinished,
    isActive,
  });
  const { boardId, total, visible, finishedShown, hiddenFinished } = view;
  const hasUnread = visible.some((thread) => thread.unread && thread.mutedAt == null);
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
  if (searchActive && threads.length > 0 && matchingThreads.length === 0) {
    listContent = (
      <SectionSearchEmpty
        onClear={() => setQuery('issues', '')}
        testId="issue-threads-search-empty"
      />
    );
  } else if (total === 0) {
    listContent = (
      <SidebarEmpty
        icon={MessageSquareIcon}
        title="No issue threads"
        hint={
          boardId
            ? 'A thread appears when an issue on this board starts working.'
            : 'A thread appears when an issue starts working.'
        }
        testId="issue-threads-empty"
      />
    );
  } else if (visible.length === 0) {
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
    listContent = visible.map((thread) => renderRow(thread, { showAgentName: true }));
  } else if (displayMode === 'issue') {
    listContent = groupThreadsByIssue(visible).map((group) => {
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
    listContent = groupThreadsByAgent(visible).map((group) => {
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
    <div className="mt-1.5 flex flex-col gap-0.5" data-testid="issue-threads-section">
      <div className="flex items-center gap-0.5 rounded-md pr-1 text-sidebar-foreground/60 transition-colors hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 py-1 text-left"
          aria-expanded={expanded}
          data-testid="issue-threads-toggle"
          onClick={toggleExpanded}
        >
          <ChevronRightIcon
            className={cn(
              'size-3.5 shrink-0 text-muted-foreground transition-transform',
              expanded && 'rotate-90',
            )}
          />
          <MessageSquareIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate font-semibold text-[11px]">Issue threads</span>
          {hasUnread && !expanded ? <UnreadDot /> : null}
          {visible.length > 0 ? (
            <span className="font-mono text-[10px] text-muted-foreground/70">{visible.length}</span>
          ) : null}
        </button>
        <IssueThreadsFilterMenu allowCurrentBoard testId="issue-threads-filter" />
        <KindDisplayMenu kind="issues" testId="issue-threads-display" />
      </div>
      {expanded ? (
        <div className="flex flex-col gap-0.5" data-testid="issue-threads-list">
          {listContent}
          {hiddenFinished > 0 ? (
            <button
              type="button"
              className="rounded-md px-1.5 py-0.5 text-left text-[11px] text-muted-foreground transition-colors hover:bg-sidebar-accent/70 hover:text-foreground"
              data-testid="issue-threads-show-finished-hidden"
              onClick={toggleShowFinished}
            >
              {hiddenFinished} finished hidden
            </button>
          ) : null}
          {showFinished && finishedShown > 0 ? (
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
