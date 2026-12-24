import { useQuery } from '@tanstack/react-query';
import { MessageSquareIcon } from 'lucide-react';
import { type ReactNode, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAgentStore } from '@/entities/agent';
import { type Department, useDepartmentStore } from '@/entities/department';
import { useSessionStore } from '@/entities/session';
import { type Thread, toClientThread, useThreadStore } from '@/entities/thread';
import { deskWorkflowThreadsQuery, useWaitingThreads } from '@/features/desk';
import { useOrgId } from '@/shared/config/location';
import { isSearchableQuery } from '@/shared/lib/searchable-query';
import { useAllSection } from '../model/all-section.store';
import { groupThreadsByAgent } from '../model/all-threads-view';
import { useArchiveView } from '../model/archive-view.store';
import { threadDepartments, useActorDepartments } from '../model/department-lookup';
import { foldStats, threadActivity } from '../model/row-status';
import { matchesSectionSearch, useSectionSearchStore } from '../model/section-search.store';
import { isThreadActive, sortThreadsByActivity } from '../model/thread-order';
import { useWorkflowsFilter } from '../model/workflows-filter.store';
import { AgentFoldCard } from './agent-fold-card';
import type { ConversationDepartment } from './conversations-row';
import { ConversationRow, type ConversationRowOptions } from './conversations-row';
import { KindDisplayMenu } from './kind-display-menu';
import { SectionSearchEmpty } from './section-search';
import { SidebarEmpty } from './sidebar-empty';
import { SidebarGroup } from './sidebar-group';
import { SidebarSkeleton } from './sidebar-skeleton';

interface WorkflowThreadsSectionProps {
  activeThreadId: string | null;
  onSelectDone: () => void;
}

export function WorkflowThreadsSection({
  activeThreadId,
  onSelectDone,
}: WorkflowThreadsSectionProps) {
  const orgId = useOrgId() ?? '';
  const archiveView = useArchiveView((state) => state.view);
  const archivedView = archiveView === 'archived';
  const expanded = useWorkflowsFilter((state) => state.threadsExpanded);
  const showArchivedThreads = useWorkflowsFilter((state) => state.showArchivedThreads);
  const toggleExpanded = useWorkflowsFilter((state) => state.toggleThreadsExpanded);
  const displayMode = useAllSection((state) => state.displayModes.workflows);
  const expandedAgents = useAllSection((state) => state.expandedAgents);
  const toggleAgentExpanded = useAllSection((state) => state.toggleAgentExpanded);
  const query = useSectionSearchStore((state) => state.queries.workflows);
  const setQuery = useSectionSearchStore((state) => state.setQuery);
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
  const includeArchived = archivedView || showArchivedThreads;
  const threadsQuery = useQuery({
    ...deskWorkflowThreadsQuery(orgId, includeArchived),
    enabled: Boolean(orgId) && expanded,
  });
  const threads = useMemo(() => {
    const summaries = threadsQuery.data ?? [];
    return summaries.map(toClientThread).filter((thread) => {
      const archived = (thread.archivedAt ?? null) !== null;
      if (archivedView) {
        return archived;
      }
      return showArchivedThreads || !archived;
    });
  }, [archivedView, showArchivedThreads, threadsQuery.data]);
  const matchingThreads = threads.filter((thread) => matchesSectionSearch(query, thread.title));
  const searchActive = isSearchableQuery(query);
  const isActive = (thread: Thread): boolean =>
    isThreadActive(thread, runningIds) || waitingIds.has(thread.id);
  const shownThreads = sortThreadsByActivity(matchingThreads, isActive);
  const hasUnread = shownThreads.some((thread) => thread.unread && thread.mutedAt == null);
  const departmentById = new Map(departments.map((department) => [department.id, department]));
  const agentById = new Map(agents.map((agent) => [agent.id, agent]));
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
  if (threadsQuery.isError) {
    listContent = (
      <SidebarEmpty
        icon={MessageSquareIcon}
        title="Failed to load workflow threads"
        testId="workflow-threads-error"
      />
    );
  } else if (threadsQuery.isPending) {
    listContent = <SidebarSkeleton rows={2} />;
  } else if (searchActive && threads.length > 0 && matchingThreads.length === 0) {
    listContent = (
      <SectionSearchEmpty
        onClear={() => setQuery('workflows', '')}
        testId="workflow-threads-search-empty"
      />
    );
  } else if (threads.length === 0) {
    listContent = (
      <SidebarEmpty
        icon={MessageSquareIcon}
        title={archivedView ? 'No archived workflow threads' : 'No workflow threads'}
        hint={
          archivedView
            ? 'Archived workflow threads are kept here.'
            : 'A thread appears when a workflow runs an agent step.'
        }
        testId={archivedView ? 'workflow-threads-archived-empty' : 'workflow-threads-empty'}
      />
    );
  } else if (displayMode === 'flat') {
    listContent = shownThreads.map((thread) => renderRow(thread, { showAgentName: true }));
  } else {
    listContent = groupThreadsByAgent(shownThreads).map((group) => {
      const agent = group.agentId ? agentById.get(group.agentId) : undefined;
      if (!agent) {
        return group.threads.map((thread) => renderRow(thread));
      }
      const key = `workflows:${agent.id}`;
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
  if (threads.length === 0 && !threadsQuery.isPending && !threadsQuery.isError && !searchActive) {
    return null;
  }
  return (
    <SidebarGroup
      testId="workflow-threads-section"
      bodyTestId="workflow-threads-list"
      expanded={expanded}
      onToggle={toggleExpanded}
      icon={<MessageSquareIcon />}
      label="Workflow threads"
      count={shownThreads.length > 0 ? shownThreads.length : undefined}
      unread={hasUnread && !expanded}
      toggleTestId="workflow-threads-toggle"
      actions={<KindDisplayMenu kind="workflows" testId="workflow-threads-display" />}
    >
      {listContent}
    </SidebarGroup>
  );
}
