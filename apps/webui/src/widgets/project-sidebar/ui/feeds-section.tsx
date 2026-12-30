import type { Feed } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  GlobeIcon,
  PlusIcon,
  RefreshCwIcon,
  RssIcon,
  Settings2Icon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { feedsQuery, useSetFeedArchived } from '@/features/feeds/feeds-queries';
import { resolveFeedIcon } from '@/features/feeds/model/feed-icons';
import { openFeedManageDialog } from '@/features/feeds/ui/feed-manage-dialog';
import { openFeedCreateDialog } from '@/features/feeds/ui/feed-settings-dialog';
import { useOrgId } from '@/shared/config/location';
import { studioPath } from '@/shared/config/routes';
import { entityColorTintClass, entityColorTintStyle } from '@/shared/lib/entity-colors';
import { cn } from '@/shared/lib/utils';
import { toast } from '@/shared/ui/toast';
import { matchesArchiveView, useArchiveView } from '../model/archive-view.store';
import { matchesSectionSearch, useSectionSearchStore } from '../model/section-search.store';
import { SectionSearch, SectionSearchEmpty } from './section-search';
import { SidebarCardAction } from './sidebar-card-action';
import { SidebarCardRow } from './sidebar-card-row';
import { SidebarCategory } from './sidebar-category';
import { SidebarEmpty } from './sidebar-empty';
import { SidebarMenu } from './sidebar-menu';
import { SidebarSkeleton } from './sidebar-skeleton';

function isFeedArchived(feed: Pick<Feed, 'archivedAt'>): boolean {
  return (feed.archivedAt ?? null) !== null;
}

export function FeedsSection({
  activeFeedId,
  onSelectDone,
}: {
  activeFeedId: string | null;
  onSelectDone: () => void;
}) {
  const orgId = useOrgId() ?? '';
  const navigate = useNavigate();
  const archiveView = useArchiveView('feeds');
  const archivedView = archiveView === 'archived';
  const listQuery = useQuery(feedsQuery(orgId, { includeArchived: archivedView }));
  const setArchived = useSetFeedArchived(orgId);
  const query = useSectionSearchStore((state) => state.queries.feeds);
  const setQuery = useSectionSearchStore((state) => state.setQuery);

  const startCreation = (): void => {
    if (!orgId) {
      return;
    }
    void openFeedCreateDialog().then((result) => {
      if (result?.action === 'created') {
        void navigate(studioPath.feed(orgId, result.feedId));
        onSelectDone();
      }
    });
  };

  const allFeeds = listQuery.data ?? [];
  const scopedFeeds = allFeeds.filter((feed) =>
    matchesArchiveView(archiveView, isFeedArchived(feed)),
  );
  const feeds = archivedView ? scopedFeeds : scopedFeeds.filter((feed) => feed.subscribed);
  const visible = feeds.filter((feed) => matchesSectionSearch(query, feed.name, feed.description));
  const toggleArchive = (feed: Feed, archived: boolean): void => {
    setArchived.mutate(
      { feedId: feed.id, archived },
      {
        onError: (error) =>
          toast.add({
            title: archived ? 'Could not restore feed' : 'Could not archive feed',
            description: error instanceof Error ? error.message : 'Request failed',
            type: 'error',
          }),
      },
    );
  };
  let content: ReactNode;
  if (listQuery.isError) {
    content = (
      <SidebarEmpty
        icon={RssIcon}
        title="Failed to load feeds"
        actionLabel={listQuery.isFetching ? 'Retrying…' : 'Try again'}
        actionIcon={RefreshCwIcon}
        actionIconClassName={listQuery.isFetching ? 'animate-spin' : undefined}
        disabled={listQuery.isFetching}
        aria-busy={listQuery.isFetching}
        onAction={() => void listQuery.refetch()}
        testId="feeds-error"
      />
    );
  } else if (listQuery.isPending) {
    content = <SidebarSkeleton rows={2} />;
  } else if (archivedView && feeds.length === 0) {
    content = (
      <SidebarEmpty
        title="No archived feeds"
        hint="Archived feeds are kept here."
        icon={RssIcon}
        testId="feeds-archived-empty"
      />
    );
  } else if (!archivedView && allFeeds.length === 0) {
    content = (
      <SidebarEmpty
        title="No feeds yet"
        hint="Follow issues, workflows and agent updates in one place."
        icon={RssIcon}
        actionLabel="New feed"
        onAction={startCreation}
        testId="feeds-empty"
      />
    );
  } else if (feeds.length === 0) {
    content = (
      <SidebarEmpty
        title="No subscribed feeds"
        hint="All shared feeds are hidden. Manage feeds to subscribe."
        icon={RssIcon}
        actionLabel="Manage feeds"
        onAction={() => void openFeedManageDialog()}
        testId="feeds-none-subscribed"
      />
    );
  } else {
    content = (
      <>
        {visible.length === 0 ? (
          <SectionSearchEmpty onClear={() => setQuery('feeds', '')} testId="feeds-search-empty" />
        ) : null}
        <div className="flex flex-col gap-0.5">
          {visible.map((feed) => (
            <FeedRow
              key={feed.id}
              feed={feed}
              active={activeFeedId === feed.id}
              onToggleArchive={() => toggleArchive(feed, !isFeedArchived(feed))}
              onOpen={() => {
                void navigate(studioPath.feed(orgId, feed.id));
                onSelectDone();
              }}
            />
          ))}
        </div>
        <span className="sr-only" data-feed-count={feeds.length} />
      </>
    );
  }
  return (
    <SidebarCategory testId="feeds-section">
      <SectionSearch
        section="feeds"
        value={query}
        onValueChange={(value) => setQuery('feeds', value)}
        label="Search feeds"
        testId="feeds-search"
      />
      {content}
    </SidebarCategory>
  );
}

function FeedRow({
  feed,
  active,
  onToggleArchive,
  onOpen,
}: {
  feed: Feed;
  active: boolean;
  onToggleArchive: () => void;
  onOpen: () => void;
}) {
  const FeedIcon = resolveFeedIcon(feed.icon);
  const meta = feed.visibility === 'org' ? 'Shared with org' : 'Personal';
  const archived = isFeedArchived(feed);
  const actions = feed.canEdit ? (
    <SidebarCardAction
      label={archived ? 'Restore feed' : 'Archive feed'}
      icon={archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
      data-testid={archived ? `feed-restore-${feed.id}` : `feed-archive-${feed.id}`}
      onClick={(event) => {
        event.stopPropagation();
        onToggleArchive();
      }}
    />
  ) : undefined;
  return (
    <SidebarCardRow
      testId={`feed-${feed.id}`}
      selected={active}
      unread={feed.unreadCount > 0}
      archived={archived}
      actionsCount={feed.canEdit ? 1 : undefined}
      actions={actions}
      leading={
        <span
          className={cn(
            'inline-flex size-7 shrink-0 items-center justify-center rounded-lg',
            entityColorTintClass(feed.color),
          )}
          style={entityColorTintStyle(feed.color)}
        >
          <FeedIcon className="size-4" aria-hidden />
        </span>
      }
      title={feed.name}
      meta={
        <span className="inline-flex items-center gap-1">
          {feed.visibility === 'org' ? (
            <GlobeIcon className="size-2.5 shrink-0" aria-hidden />
          ) : null}
          {meta}
        </span>
      }
      metaRight={
        feed.unreadCount > 0 ? (
          <span
            className="shrink-0 rounded-full bg-primary/10 px-1.5 font-medium text-[10px] text-primary tabular-nums"
            data-testid={`feed-unread-${feed.id}`}
          >
            {feed.unreadCount}
          </span>
        ) : null
      }
      onClick={onOpen}
    />
  );
}

export function FeedsSectionActions() {
  const orgId = useOrgId() ?? '';
  const navigate = useNavigate();
  const startCreation = () =>
    void openFeedCreateDialog().then((result) => {
      if (result?.action === 'created') {
        void navigate(studioPath.feed(orgId, result.feedId));
      }
    });
  return (
    <SidebarMenu
      config={{
        trigger: { label: 'Feeds actions', testId: 'feeds-section-menu' },
        search: 'feeds',
        createAction: {
          label: 'New feed',
          testId: 'feeds-header-create',
          onClick: startCreation,
        },
        sections: [
          {
            id: 'actions',
            label: 'Actions',
            items: [
              {
                kind: 'action',
                id: 'new-feed',
                label: 'New feed',
                icon: PlusIcon,
                testId: 'feeds-create',
                onClick: startCreation,
              },
              {
                kind: 'action',
                id: 'manage-feeds',
                label: 'Manage feeds',
                icon: Settings2Icon,
                testId: 'feeds-manage',
                onClick: () => void openFeedManageDialog(),
              },
            ],
          },
        ],
      }}
    />
  );
}
