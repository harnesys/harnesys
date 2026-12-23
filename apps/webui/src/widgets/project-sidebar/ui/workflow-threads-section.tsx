import { useQuery } from '@tanstack/react-query';
import { MessageSquareIcon } from 'lucide-react';
import { type ReactNode, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { type Department, useDepartmentStore } from '@/entities/department';
import { useSessionStore } from '@/entities/session';
import { type Thread, toClientThread, useThreadStore } from '@/entities/thread';
import { deskWorkflowThreadsQuery, useWaitingThreads } from '@/features/desk';
import { useOrgId } from '@/shared/config/location';
import { isSearchableQuery } from '@/shared/lib/searchable-query';
import { Skeleton } from '@/shared/ui/skeleton';
import { useArchiveView } from '../model/archive-view.store';
import { threadDepartments, useActorDepartments } from '../model/department-lookup';
import { matchesSectionSearch, useSectionSearchStore } from '../model/section-search.store';
import { isThreadActive, sortThreadsByActivity } from '../model/thread-order';
import { useWorkflowsFilter } from '../model/workflows-filter.store';
import type { ConversationDepartment } from './conversations-row';
import { ConversationRow } from './conversations-row';
import { SectionSearchEmpty } from './section-search';
import { SidebarEmpty } from './sidebar-empty';
import { SidebarGroupHeader } from './sidebar-group-header';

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
  const query = useSectionSearchStore((state) => state.queries.workflows);
  const setQuery = useSectionSearchStore((state) => state.setQuery);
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
  const departmentsOf = (thread: Thread): ConversationDepartment[] =>
    threadDepartments(thread, actorDepartments)
      .map((id) => departmentById.get(id))
      .filter((department): department is Department => department !== undefined)
      .map((department) => ({ id: department.id, name: department.name }));
  let listContent: ReactNode;
  if (threadsQuery.isError) {
    listContent = (
      <SidebarEmpty title="Failed to load workflow threads" testId="workflow-threads-error" />
    );
  } else if (threadsQuery.isPending) {
    listContent = (
      <div className="flex flex-col gap-1 px-1">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-full" />
      </div>
    );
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
  } else {
    listContent = shownThreads.map((thread) => (
      <ConversationRow
        key={thread.id}
        thread={thread}
        viewerActorId={viewerActorId}
        selected={activeThreadId === thread.id}
        onSelectDone={onSelectDone}
        departments={departmentsOf(thread)}
        showAgentName
      />
    ));
  }
  return (
    <div className="flex min-w-0 flex-col gap-0.5" data-testid="workflow-threads-section">
      <SidebarGroupHeader
        expanded={expanded}
        onToggle={toggleExpanded}
        icon={<MessageSquareIcon />}
        label="Workflow threads"
        count={shownThreads.length > 0 ? shownThreads.length : undefined}
        unread={hasUnread && !expanded}
        toggleTestId="workflow-threads-toggle"
      />
      {expanded ? (
        <div className="flex flex-col gap-2" data-testid="workflow-threads-list">
          <div className="flex flex-col gap-0.5">{listContent}</div>
        </div>
      ) : null}
    </div>
  );
}
