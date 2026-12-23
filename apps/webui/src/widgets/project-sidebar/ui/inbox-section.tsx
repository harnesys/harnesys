import { useQuery } from '@tanstack/react-query';
import { FilterIcon, InboxIcon } from 'lucide-react';
import { type ReactNode, useMemo } from 'react';
import type { Agent } from '@/entities/agent';
import { useAgentStore } from '@/entities/agent';
import { approvalsQuery } from '@/entities/approval';
import { type Thread, toClientThread } from '@/entities/thread';
import { deskThreadsQuery } from '@/features/desk';
import {
  openInboxEventDialog,
  useDeleteInboxNotification,
  useInboxItems,
  useInboxUnread,
  useMarkInboxRead,
  useSetInboxArchived,
} from '@/features/manage-inbox';
import { useOrgId } from '@/shared/config/location';
import { isSearchableQuery } from '@/shared/lib/searchable-query';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { DropdownMenuSeparator } from '@/shared/ui/dropdown-menu';
import { Skeleton } from '@/shared/ui/skeleton';
import { matchesArchiveView, useArchiveView } from '../model/archive-view.store';
import {
  buildInboxEntries,
  groupInboxEntries,
  INBOX_EVENT_SECTION_LABELS,
  type InboxEventEntry,
  isInboxItemArchived,
  matchesInboxEntry,
} from '../model/inbox-events';
import { useInboxFilter } from '../model/inbox-filter.store';
import { useSectionSearchStore } from '../model/section-search.store';
import { useOpenThread } from '../model/thread-actions';
import { useVisibleThreadCategories } from '../model/thread-load-scope';
import { inboxSectionIcon } from './inbox-event-meta';
import { InboxEventRow } from './inbox-event-row';
import { InboxFilterOptions } from './inbox-filter-menu';
import { InboxThreadRow } from './inbox-thread-row';
import { SectionMenu } from './section-menu';
import { SectionSearch, SectionSearchEmpty, SectionSearchToggle } from './section-search';
import { SidebarEmpty } from './sidebar-empty';
import { SidebarGroupHeader } from './sidebar-group-header';

export function InboxSectionActions() {
  return (
    <SectionMenu label="Inbox actions" contentClassName="w-56" testId="inbox-section-menu">
      <SectionSearchToggle section="inbox" />
      <DropdownMenuSeparator />
      <InboxFilterOptions />
    </SectionMenu>
  );
}

export function InboxSection({
  waitingThreads,
  errorThreads,
  activeThreadId,
  onSelectDone,
}: {
  waitingThreads: Thread[];
  errorThreads: Thread[];
  activeThreadId: string | null;
  onSelectDone: () => void;
}) {
  const agents = useAgentStore((state) => state.items);
  const openThread = useOpenThread();
  const query = useSectionSearchStore((state) => state.queries.inbox);
  const setQuery = useSectionSearchStore((state) => state.setQuery);
  const orgId = useOrgId() ?? '';
  const archiveView = useArchiveView((state) => state.view);
  const archivedView = archiveView === 'archived';
  const status = useInboxFilter((state) => state.status);
  const hiddenKinds = useInboxFilter((state) => state.hiddenKinds);
  const collapsedKinds = useInboxFilter((state) => state.collapsedKinds);
  const sort = useInboxFilter((state) => state.sort);
  const toggleCollapsedKind = useInboxFilter((state) => state.toggleCollapsedKind);
  const reset = useInboxFilter((state) => state.reset);
  const itemsQuery = useInboxItems(undefined, status, archivedView ? { archived: true } : {});
  const visibleThreadCategories = useVisibleThreadCategories();
  const archivedThreadsQuery = useQuery({
    ...deskThreadsQuery(orgId, {
      includeArchived: true,
      categories: visibleThreadCategories,
    }),
    enabled: Boolean(orgId) && archivedView && visibleThreadCategories.length > 0,
  });
  const markRead = useMarkInboxRead();
  const deleteItem = useDeleteInboxNotification();
  const setArchived = useSetInboxArchived();
  const itemRows = useMemo(
    () =>
      (itemsQuery.data?.pages.flatMap((page) => page.items) ?? []).filter((item) =>
        matchesArchiveView(archiveView, isInboxItemArchived(item)),
      ),
    [archiveView, itemsQuery.data],
  );
  const archivedThreads = useMemo(() => {
    if (!archivedView) {
      return [];
    }
    return (archivedThreadsQuery.data ?? [])
      .filter((summary) => summary.kind !== 'workflow' && (summary.archivedAt ?? null) !== null)
      .map(toClientThread);
  }, [archivedThreadsQuery.data, archivedView]);
  const archivedErrorThreads = archivedThreads.filter((thread) => thread.lastError != null);
  const archivedErrorIds = new Set(archivedErrorThreads.map((thread) => thread.id));
  const archivedWaitingThreads = archivedThreads.filter(
    (thread) =>
      !archivedErrorIds.has(thread.id) &&
      (thread.activeRun?.status === 'waiting' || thread.activeRun?.status === 'needs_input'),
  );
  const entryWaitingThreads = archivedView ? archivedWaitingThreads : waitingThreads;
  const entryErrorThreads = archivedView ? archivedErrorThreads : errorThreads;
  const approvals = useQuery({
    ...approvalsQuery(orgId),
    enabled: Boolean(orgId) && itemRows.some((item) => item.kind === 'approval'),
  });
  const approvalStatusById = new Map(
    (approvals.data?.items ?? []).map((approval) => [approval.id, approval.status] as const),
  );
  const agentNameOf = (thread: Thread): string => {
    const agent: Agent | undefined = thread.agentId
      ? agents.find((item) => item.id === thread.agentId)
      : undefined;
    return agent?.name ?? thread.title;
  };
  const entries = buildInboxEntries({
    items: itemRows,
    waitingThreads: entryWaitingThreads,
    errorThreads: entryErrorThreads,
    status: archivedView ? 'unread' : status,
  });
  const matchingEntries = entries.filter((entry) => matchesInboxEntry(entry, query, agentNameOf));
  const groups = groupInboxEntries(matchingEntries, hiddenKinds, sort);
  const clearFilters = () => {
    reset();
    setQuery('inbox', '');
  };
  const loadingOnly = itemsQuery.isPending && entries.length === 0;
  const searchActive = isSearchableQuery(query);
  let content: ReactNode;
  if (loadingOnly) {
    content = (
      <div className="flex flex-col gap-1 px-1" data-testid="inbox-loading">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    );
  } else if (entries.length === 0) {
    let emptyContent: ReactNode;
    if (archivedView) {
      emptyContent = (
        <SidebarEmpty
          title="No archived inbox items"
          hint="Archived notifications, approvals and threads are kept here."
          icon={InboxIcon}
          testId="inbox-archived-empty"
        />
      );
    } else if (status === 'history') {
      emptyContent = (
        <SidebarEmpty
          title="No inbox history"
          hint="Read notifications and decided approvals are kept here."
          icon={InboxIcon}
          testId="inbox-history-empty"
        />
      );
    } else {
      emptyContent = (
        <SidebarEmpty
          title="All caught up"
          hint="Approvals, mentions, assignments and waiting threads land here."
          icon={InboxIcon}
          testId="inbox-empty"
        />
      );
    }
    content = emptyContent;
  } else if (groups.length === 0) {
    content =
      searchActive && hiddenKinds.length === 0 ? (
        <SectionSearchEmpty onClear={() => setQuery('inbox', '')} testId="inbox-search-empty" />
      ) : (
        <div className="flex flex-col gap-0.5">
          <SidebarEmpty
            title="Nothing matches"
            hint="Adjust the inbox filters or search."
            icon={FilterIcon}
            testId="inbox-no-match"
          />
          <button
            type="button"
            className="rounded-md px-1.5 py-0.5 text-left text-[11px] text-muted-foreground transition-colors hover:bg-sidebar-accent/70 hover:text-foreground"
            data-testid="inbox-filter-reset-inline"
            onClick={clearFilters}
          >
            Reset filters
          </button>
        </div>
      );
  } else {
    content = groups.map((group) => {
      const collapsed = collapsedKinds.includes(group.section);
      const Icon = inboxSectionIcon(group.section);
      return (
        <div
          key={group.section}
          className="flex min-w-0 flex-col gap-0.5"
          data-testid={`inbox-group-${group.section}`}
        >
          <SidebarGroupHeader
            expanded={!collapsed}
            onToggle={() => toggleCollapsedKind(group.section)}
            icon={<Icon />}
            label={INBOX_EVENT_SECTION_LABELS[group.section]}
            count={group.entries.length}
            toggleTestId={`inbox-group-toggle-${group.section}`}
          />
          {collapsed ? null : group.entries.map((entry) => renderEntry(entry))}
        </div>
      );
    });
  }

  function renderEntry(entry: InboxEventEntry): ReactNode {
    if ('thread' in entry) {
      return (
        <InboxThreadRow
          key={entry.key}
          thread={entry.thread}
          agentName={agentNameOf(entry.thread)}
          selected={activeThreadId === entry.thread.id}
          onSelect={() => {
            openThread(entry.thread);
            onSelectDone();
          }}
        />
      );
    }
    return (
      <InboxEventRow
        key={entry.key}
        item={entry.item}
        approvalStatus={
          entry.item.kind === 'approval'
            ? (approvalStatusById.get(entry.item.sourceId ?? '') ?? null)
            : null
        }
        archived={archivedView}
        dimmed={
          archivedView ||
          status === 'history' ||
          (entry.item.kind !== 'approval' && entry.item.readAt !== null)
        }
        markPending={markRead.isPending}
        deletePending={deleteItem.isPending}
        archivePending={setArchived.isPending}
        onOpen={() => {
          openInboxEventDialog(entry.item);
        }}
        onMarkRead={() => markRead.mutate(entry.item.id)}
        onDelete={() => deleteItem.mutate(entry.item.id)}
        onToggleArchive={() => setArchived.mutate({ item: entry.item, archived: !archivedView })}
      />
    );
  }

  return (
    <div className="flex flex-col gap-2 pb-1" data-testid="inbox-section">
      <SectionSearch
        section="inbox"
        value={query}
        onValueChange={(value) => setQuery('inbox', value)}
        label="Search inbox"
        testId="inbox-search"
      />
      {itemsQuery.isError ? (
        <p className="px-2 pb-1 text-[11px] text-destructive" data-testid="inbox-events-error">
          {itemsQuery.error instanceof Error
            ? itemsQuery.error.message
            : 'Inbox events are unavailable.'}
        </p>
      ) : null}
      {content}
      {itemsQuery.hasNextPage && !loadingOnly && groups.length > 0 ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="mx-1 h-7 justify-center text-muted-foreground text-xs"
          disabled={itemsQuery.isFetchingNextPage}
          onClick={() => {
            void itemsQuery.fetchNextPage();
          }}
          data-testid="inbox-load-more"
        >
          {itemsQuery.isFetchingNextPage ? 'Loading…' : 'Load more'}
        </Button>
      ) : null}
      <span className="sr-only" data-inbox-event-count={entries.length} />
    </div>
  );
}

export function InboxSectionBadge({ waiting, errors }: { waiting: Thread[]; errors: Thread[] }) {
  const orgId = useOrgId() ?? '';
  const unread = useInboxUnread(orgId).data?.unread ?? 0;
  const errorIds = new Set(errors.map((thread) => thread.id));
  const waitingIds = new Set(
    waiting.filter((thread) => !errorIds.has(thread.id)).map((thread) => thread.id),
  );
  return inboxCountBadge(errorIds.size, unread + waitingIds.size);
}

function inboxCountBadge(errors: number, attention: number): ReactNode {
  const badges: ReactNode[] = [];
  if (errors > 0) {
    badges.push(
      <Badge
        key="errors"
        variant="destructive"
        className="h-4 px-1.5 font-normal text-[10px] tabular-nums leading-none"
      >
        {errors}
      </Badge>,
    );
  }
  if (attention > 0) {
    badges.push(
      <Badge
        key="attention"
        variant="secondary"
        className="h-4 bg-status-warn/15 px-1.5 font-normal text-[10px] text-status-warn tabular-nums leading-none"
      >
        {attention}
      </Badge>,
    );
  }
  return badges.length > 0 ? <span className="flex items-center gap-1">{badges}</span> : null;
}
