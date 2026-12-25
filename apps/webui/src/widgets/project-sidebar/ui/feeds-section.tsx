import { useQuery } from '@tanstack/react-query';
import { GlobeIcon, PlusIcon, RssIcon, Settings2Icon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { feedsQuery } from '@/features/feeds/feeds-queries';
import { resolveFeedIcon } from '@/features/feeds/model/feed-icons';
import { openFeedManageDialog } from '@/features/feeds/ui/feed-manage-dialog';
import { openFeedCreateDialog } from '@/features/feeds/ui/feed-settings-dialog';
import { useOrgId } from '@/shared/config/location';
import { studioPath } from '@/shared/config/routes';
import { entityColorTintClass, entityColorTintStyle } from '@/shared/lib/entity-colors';
import { cn } from '@/shared/lib/utils';
import { matchesSectionSearch, useSectionSearchStore } from '../model/section-search.store';
import { SectionSearch, SectionSearchEmpty } from './section-search';
import { SidebarCardRow } from './sidebar-card-row';
import { SidebarCategory } from './sidebar-category';
import { SidebarEmpty } from './sidebar-empty';
import { SidebarMenu } from './sidebar-menu';
import { SidebarSkeleton } from './sidebar-skeleton';

export function FeedsSection({
  activeFeedId,
  onSelectDone,
}: {
  activeFeedId: string | null;
  onSelectDone: () => void;
}) {
  const orgId = useOrgId() ?? '';
  const navigate = useNavigate();
  const listQuery = useQuery(feedsQuery(orgId));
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
  const feeds = allFeeds.filter((feed) => feed.subscribed);
  const visible = feeds.filter((feed) => matchesSectionSearch(query, feed.name, feed.description));
  let content: ReactNode;
  if (listQuery.isError) {
    content = <SidebarEmpty icon={RssIcon} title="Failed to load feeds" testId="feeds-error" />;
  } else if (listQuery.isPending) {
    content = <SidebarSkeleton rows={2} />;
  } else if (allFeeds.length === 0) {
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
        {visible.map((feed) => {
          const FeedIcon = resolveFeedIcon(feed.icon);
          const meta = feed.visibility === 'org' ? 'Shared with org' : 'Personal';
          return (
            <SidebarCardRow
              key={feed.id}
              testId={`feed-${feed.id}`}
              selected={activeFeedId === feed.id}
              unread={feed.unreadCount > 0}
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
              onClick={() => {
                void navigate(studioPath.feed(orgId, feed.id));
                onSelectDone();
              }}
            />
          );
        })}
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

export function FeedsSectionActions() {
  const orgId = useOrgId() ?? '';
  const navigate = useNavigate();
  return (
    <SidebarMenu
      config={{
        trigger: { label: 'Feeds actions', testId: 'feeds-section-menu' },
        search: 'feeds',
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
                onClick: () =>
                  void openFeedCreateDialog().then((result) => {
                    if (result?.action === 'created') {
                      void navigate(studioPath.feed(orgId, result.feedId));
                    }
                  }),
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
