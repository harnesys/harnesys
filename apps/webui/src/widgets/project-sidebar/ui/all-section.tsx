import {
  ChevronRightIcon,
  FilterIcon,
  ListIcon,
  ListTreeIcon,
  MessageSquareIcon,
  PlusIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { Agent } from '@/entities/agent';
import { useAgentStore } from '@/entities/agent';
import { type Department, useDepartmentStore } from '@/entities/department';
import { useIssueBoardStore, useIssueStore } from '@/entities/issue';
import { useSessionStore } from '@/entities/session';
import { type Thread, useThreadStore } from '@/entities/thread';
import { openCreateChatDialog } from '@/features/create-chat';
import { useAutomationsInProjects, useWaitingThreads } from '@/features/desk';
import { useOrgId } from '@/shared/config/location';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { useAllSection } from '../model/all-section.store';
import {
  ALL_KIND_LABELS,
  ALL_SCOPE_MINE,
  ALL_SCOPE_ORG,
  type AllKindGroup,
  allThreadsView,
  threadAgentId,
} from '../model/all-threads-view';
import { threadDepartments, useActorDepartments } from '../model/department-lookup';
import { createIssueThreadFilter } from '../model/issue-thread-filter';
import { useIssueThreadsFilter } from '../model/issue-threads-filter.store';
import { foldStats, highestActivity, type RowActivity, threadActivity } from '../model/row-status';
import { useOpenThread } from '../model/thread-actions';
import { isThreadActive } from '../model/thread-order';
import { AgentFoldCard } from './agent-fold-card';
import { ALL_KIND_ICONS } from './all-kind-meta';
import { AllSectionSkeleton } from './all-section-skeleton';
import { AllSectionToolbar } from './all-section-toolbar';
import { ConversationRow } from './conversations-row';
import { IssueThreadsFilterMenu } from './issue-threads-filter-menu';
import { SidebarEmpty } from './sidebar-empty';

interface AllSectionProps {
  activeThreadId: string | null;
  onSelectDone: () => void;
  loading?: boolean;
}

export function AllSection({ activeThreadId, onSelectDone, loading = false }: AllSectionProps) {
  const orgId = useOrgId() ?? '';
  const threads = useThreadStore(
    useShallow((state) => (orgId ? state.items.filter((item) => item.orgId === orgId) : [])),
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
  const automations = useAutomationsInProjects(orgId ? [orgId] : []);
  const triggerThreadIds = new Set(
    automations.map((item) => item.threadId).filter((id): id is string => id !== null),
  );
  const actorDepartments = useActorDepartments();
  const runningIds = useSessionStore(useShallow((state) => Object.keys(state.activeRuns)));
  const waitingIds = new Set(useWaitingThreads(orgId ? [orgId] : []).map((thread) => thread.id));
  const unitScopes = useAllSection((state) => state.unitScopes);
  const views = useAllSection((state) => state.views);
  const query = useAllSection((state) => state.query);
  const kindOrder = useAllSection((state) => state.kindOrder);
  const hiddenKinds = useAllSection((state) => state.hiddenKinds);
  const collapsedKinds = useAllSection((state) => state.collapsedKinds);
  const expandedAgents = useAllSection((state) => state.expandedAgents);
  const displayMode = useAllSection((state) => state.displayMode);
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
  const toggleAgentExpanded = useAllSection((state) => state.toggleAgentExpanded);
  const resetFilters = useAllSection((state) => state.resetFilters);
  const resetSections = useAllSection((state) => state.resetSections);
  const startChat = useStartChat();
  const agentById = new Map(agents.map((agent) => [agent.id, agent]));
  const departmentById = new Map(departments.map((department) => [department.id, department]));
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
  const view = allThreadsView({
    threads,
    triggerThreadIds,
    viewerActorId,
    departmentsOf,
    unitScopes: scopes,
    views,
    query,
    kindOrder,
    hiddenKinds,
    isActive,
    flatSort: displayMode === 'flat' ? flatSort : null,
    agentNameOf: (thread) => {
      const agentId = threadAgentId(thread);
      return agentId ? (agentById.get(agentId)?.name ?? null) : null;
    },
    issueThreadVisible,
  });
  const renderRow = (thread: Thread, dimmedAvatar = false) => (
    <ConversationRow
      key={thread.id}
      thread={thread}
      viewerActorId={viewerActorId}
      selected={activeThreadId === thread.id}
      onSelectDone={onSelectDone}
      departments={[]}
      statusMode="inline"
      dimmedAvatar={dimmedAvatar}
    />
  );
  const renderKind = (group: AllKindGroup) => (
    <AllKindSection
      key={group.kind}
      group={group}
      collapsed={collapsedKinds.includes(group.kind)}
      flat={displayMode === 'flat'}
      onToggle={() => toggleKindCollapsed(group.kind)}
      renderRow={renderRow}
      agentById={agentById}
      departmentById={departmentById}
      expandedAgents={expandedAgents}
      onToggleAgent={toggleAgentExpanded}
      activityOf={activityOf}
    />
  );
  const resetAll = () => {
    resetFilters();
    resetSections();
  };
  let content: ReactNode;
  if (loading && threads.length === 0) {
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
  } else if (view.total === 0) {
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
    content = view.kindGroups.map(renderKind);
  }
  return (
    <div className="flex flex-col gap-2 pb-1" data-testid="all-section">
      <AllSectionToolbar />
      {content}
    </div>
  );
}

function AllKindSection({
  group,
  collapsed,
  flat,
  onToggle,
  renderRow,
  agentById,
  departmentById,
  expandedAgents,
  onToggleAgent,
  activityOf,
}: {
  group: AllKindGroup;
  collapsed: boolean;
  flat: boolean;
  onToggle: () => void;
  renderRow: (thread: Thread, dimmedAvatar?: boolean) => ReactNode;
  agentById: ReadonlyMap<string, Agent>;
  departmentById: ReadonlyMap<string, Department>;
  expandedAgents: readonly string[];
  onToggleAgent: (key: string) => void;
  activityOf: (thread: Thread) => RowActivity | null;
}) {
  const Icon = ALL_KIND_ICONS[group.kind];
  let content: ReactNode;
  if (collapsed) {
    content = null;
  } else if (flat || group.agentGroups.length === 0) {
    content = group.threads.map((thread) => renderRow(thread));
  } else {
    content = group.agentGroups.map((agentGroup) => {
      if (!agentGroup.agentId) {
        return agentGroup.threads.map((thread) => renderRow(thread));
      }
      const agent = agentById.get(agentGroup.agentId);
      if (!agent) {
        return agentGroup.threads.map((thread) => renderRow(thread));
      }
      const key = `${group.kind}:${agent.id}`;
      return (
        <AgentFoldCard
          key={key}
          agent={agent}
          unitName={
            agent.departmentId ? (departmentById.get(agent.departmentId)?.name ?? null) : null
          }
          stats={foldStats(agentGroup.threads.map(activityOf))}
          activity={highestActivity(agentGroup.threads.map(activityOf))}
          unread={agentGroup.threads.some((thread) => thread.unread && thread.mutedAt == null)}
          expanded={expandedAgents.includes(key)}
          onToggle={() => onToggleAgent(key)}
        >
          {agentGroup.threads.map((thread) => renderRow(thread, true))}
        </AgentFoldCard>
      );
    });
  }
  return (
    <div data-testid={`all-kind-${group.kind}`}>
      <div className="flex items-center">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 py-1 text-left text-sidebar-foreground/60 transition-colors hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground"
          aria-expanded={!collapsed}
          data-testid={`all-kind-toggle-${group.kind}`}
          onClick={onToggle}
        >
          <ChevronRightIcon
            className={cn(
              'size-3.5 shrink-0 text-muted-foreground transition-transform',
              !collapsed && 'rotate-90',
            )}
          />
          <Icon className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="min-w-0 truncate font-semibold text-[11px]">
            {ALL_KIND_LABELS[group.kind]}
          </span>
          <span className="font-mono text-[10px] text-muted-foreground/50">
            {group.threads.length}
          </span>
        </button>
        {group.kind === 'issues' ? (
          <IssueThreadsFilterMenu allowCurrentBoard={false} testId="issues-kind-filter" />
        ) : null}
      </div>
      {content}
    </div>
  );
}

export function AllSectionActions() {
  const startChat = useStartChat();
  const displayMode = useAllSection((state) => state.displayMode);
  const toggleDisplayMode = useAllSection((state) => state.toggleDisplayMode);
  const flat = displayMode === 'flat';
  const modeLabel = flat ? 'Grouped tree' : 'Flat list';
  const ModeIcon = flat ? ListTreeIcon : ListIcon;
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        title="New chat"
        aria-label="New chat"
        data-testid="all-create-chat"
        onClick={startChat}
      >
        <PlusIcon className="size-3.5 text-sidebar-foreground/50 group-hover/button:text-sidebar-foreground" />
        <span className="sr-only">New chat</span>
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        title={modeLabel}
        aria-label={modeLabel}
        data-testid="all-display-mode"
        onClick={toggleDisplayMode}
      >
        <ModeIcon className="size-3.5 text-sidebar-foreground/50 group-hover/button:text-sidebar-foreground" />
        <span className="sr-only">{modeLabel}</span>
      </Button>
    </>
  );
}

function useStartChat(): () => void {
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
