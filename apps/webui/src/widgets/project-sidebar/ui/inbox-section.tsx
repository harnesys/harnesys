import { useQuery } from '@tanstack/react-query';
import { ChevronRightIcon, FilterIcon, InboxIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Agent } from '@/entities/agent';
import { useAgentStore } from '@/entities/agent';
import { approvalsQuery } from '@/entities/approval';
import type { Thread } from '@/entities/thread';
import {
  openInboxEventDialog,
  useDeleteInboxNotification,
  useInboxItems,
  useInboxUnread,
  useMarkInboxRead,
} from '@/features/manage-inbox';
import { useOrgId } from '@/shared/config/location';
import { isSearchableQuery } from '@/shared/lib/searchable-query';
import { cn } from '@/shared/lib/utils';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Skeleton } from '@/shared/ui/skeleton';
import {
  buildInboxEntries,
  groupInboxEntries,
  INBOX_EVENT_SECTION_LABELS,
  type InboxEventEntry,
  matchesInboxEntry,
} from '../model/inbox-events';
import { useInboxFilter } from '../model/inbox-filter.store';
import { useSectionSearchStore } from '../model/section-search.store';
import { useOpenThread } from '../model/thread-actions';
import { inboxSectionIcon } from './inbox-event-meta';
import { InboxEventRow } from './inbox-event-row';
import { InboxFilterMenu } from './inbox-filter-menu';
import { InboxThreadRow } from './inbox-thread-row';
import { SectionSearch, SectionSearchEmpty, SectionSearchToggle } from './section-search';
import { SidebarEmpty } from './sidebar-empty';

export function InboxSectionActions() {
  return (
    <>
      <SectionSearchToggle section="inbox" />
      <InboxFilterMenu />
    </>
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
  const status = useInboxFilter((state) => state.status);
  const hiddenKinds = useInboxFilter((state) => state.hiddenKinds);
  const collapsedKinds = useInboxFilter((state) => state.collapsedKinds);
  const sort = useInboxFilter((state) => state.sort);
  const toggleCollapsedKind = useInboxFilter((state) => state.toggleCollapsedKind);
  const reset = useInboxFilter((state) => state.reset);
  const itemsQuery = useInboxItems(undefined, status);
  const markRead = useMarkInboxRead();
  const deleteItem = useDeleteInboxNotification();
  const itemRows = itemsQuery.data?.pages.flatMap((page) => page.items) ?? [];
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
    waitingThreads,
    errorThreads,
    status,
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
    content =
      status === 'history' ? (
        <SidebarEmpty
          title="No inbox history"
          hint="Read notifications and decided approvals are kept here."
          icon={InboxIcon}
          testId="inbox-history-empty"
        />
      ) : (
        <SidebarEmpty
          title="All caught up"
          hint="Approvals, mentions, assignments and waiting threads land here."
          icon={InboxIcon}
          testId="inbox-empty"
        />
      );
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
        <div key={group.section} data-testid={`inbox-group-${group.section}`}>
          <button
            type="button"
            className="flex w-full min-w-0 items-center gap-1.5 rounded-md px-2 py-1 text-left text-sidebar-foreground/60 transition-colors hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground"
            aria-expanded={!collapsed}
            data-testid={`inbox-group-toggle-${group.section}`}
            onClick={() => toggleCollapsedKind(group.section)}
          >
            <ChevronRightIcon
              className={cn(
                'size-3.5 shrink-0 text-muted-foreground transition-transform',
                !collapsed && 'rotate-90',
              )}
            />
            <Icon className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 truncate font-semibold text-[11px]">
              {INBOX_EVENT_SECTION_LABELS[group.section]}
            </span>
            <span className="font-mono text-[10px] text-muted-foreground/70">
              {group.entries.length}
            </span>
          </button>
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
        dimmed={
          status === 'history' || (entry.item.kind !== 'approval' && entry.item.readAt !== null)
        }
        markPending={markRead.isPending}
        deletePending={deleteItem.isPending}
        onOpen={() => {
          openInboxEventDialog(entry.item);
        }}
        onMarkRead={() => markRead.mutate(entry.item.id)}
        onDelete={() => deleteItem.mutate(entry.item.id)}
      />
    );
  }

  return (
    <div className="flex flex-col gap-0.5 pb-1" data-testid="inbox-section">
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
