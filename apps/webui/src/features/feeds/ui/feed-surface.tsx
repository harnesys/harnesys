import { useQuery } from '@tanstack/react-query';
import { CheckCheckIcon, CogIcon, GlobeIcon, PlusIcon, RefreshCwIcon, RssIcon } from 'lucide-react';
import { useNavigate } from 'react-router';
import { useIdeStore } from '@/features/ide';
import { fetchFeed } from '@/shared/api/feeds';
import { studioPath } from '@/shared/config/routes';
import { entityColorTintClass, entityColorTintStyle } from '@/shared/lib/entity-colors';
import { cn } from '@/shared/lib/utils';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/shared/ui/empty';
import { PageHeader, PageHeaderIcon } from '@/shared/ui/page-header';
import { Spinner } from '@/shared/ui/spinner';
import { toast } from '@/shared/ui/toast';
import { feedEntriesQuery, feedsQuery, useMarkFeedRead } from '../feeds-queries';
import { feedErrorMessage } from '../model/feed-errors';
import { resolveFeedIcon } from '../model/feed-icons';
import { openFeedPostDialog } from './feed-composer';
import { openFeedSettingsDialog } from './feed-settings-dialog';
import { FeedTimeline } from './feed-timeline';

export function FeedSurface({ orgId, feedId }: { orgId: string; feedId: string }) {
  const navigate = useNavigate();
  const feedsResult = useQuery(feedsQuery(orgId));
  const listedFeed = feedsResult.data?.find((item) => item.id === feedId);
  const detailQuery = useQuery({
    queryKey: ['feeds', 'detail', orgId, feedId],
    queryFn: () => fetchFeed(orgId, feedId),
    enabled: Boolean(orgId && feedId) && feedsResult.isSuccess && listedFeed === undefined,
    retry: false,
  });
  const entriesResult = useQuery(feedEntriesQuery(orgId, feedId));
  const feed = listedFeed ?? detailQuery.data;
  const markRead = useMarkFeedRead(orgId, feedId);

  const markAllRead = (): void => {
    markRead.mutate(undefined, {
      onError: (error) =>
        toast.add({
          title: 'Could not mark feed read',
          description: feedErrorMessage(error, 'Request failed'),
          type: 'error',
        }),
    });
  };

  const openSettings = (): void => {
    if (!feed?.canEdit) {
      return;
    }
    void openFeedSettingsDialog(feed).then((result) => {
      if (result?.action === 'removed') {
        useIdeStore.getState().closeByEntity(orgId, 'feed', feedId);
        void navigate(studioPath.desk(orgId));
      }
    });
  };

  if (
    feedsResult.isPending ||
    (feedsResult.isSuccess && listedFeed === undefined && detailQuery.isPending)
  ) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Spinner className="size-5 text-muted-foreground" />
      </div>
    );
  }
  if (feedsResult.isError) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
        <p className="text-muted-foreground text-sm">
          {feedErrorMessage(feedsResult.error, 'Failed to load feeds')}
        </p>
        <Button variant="outline" size="sm" onClick={() => void feedsResult.refetch()}>
          Retry
        </Button>
      </div>
    );
  }
  if (!feed) {
    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <RssIcon className="size-4" aria-hidden />
            </EmptyMedia>
            <EmptyTitle>Feed not found</EmptyTitle>
            <EmptyDescription>
              This feed no longer exists or is not visible to you.
            </EmptyDescription>
          </EmptyHeader>
          <Button variant="outline" size="sm" onClick={() => void navigate(studioPath.desk(orgId))}>
            Back to desk
          </Button>
        </Empty>
      </div>
    );
  }

  const FeedIcon = resolveFeedIcon(feed.icon);
  const refreshing = entriesResult.isFetching || feedsResult.isFetching;
  const hasUnread = feed.unreadCount > 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="ide-feed">
      <PageHeader
        icon={
          <PageHeaderIcon
            className={entityColorTintClass(feed.color)}
            style={entityColorTintStyle(feed.color)}
          >
            <FeedIcon className="size-4" aria-hidden />
          </PageHeaderIcon>
        }
        title={feed.name}
        badge={
          <div className="flex shrink-0 items-center gap-1">
            {feed.visibility === 'org' ? (
              <Badge variant="outline" className="gap-1 text-[10px]">
                <GlobeIcon className="size-2.5" aria-hidden />
                Shared
              </Badge>
            ) : null}
            {hasUnread ? (
              <Badge variant="secondary" data-testid="feed-unread-count">
                {feed.unreadCount} unread
              </Badge>
            ) : null}
          </div>
        }
        subtitle={
          feed.description ||
          (feed.visibility === 'org' ? 'Shared activity feed' : 'Personal activity feed')
        }
        menu={[
          {
            id: 'new-post',
            label: 'New Post',
            icon: <PlusIcon className="size-3.5" />,
            testId: 'feed-new-post',
            section: 'primary',
            toolbar: 'button',
            variant: 'default',
            onClick: () => void openFeedPostDialog({ orgId, feedId, feedName: feed.name }),
          },
          {
            id: 'mark-all-read',
            label: 'Mark all read',
            icon: <CheckCheckIcon className="size-3.5" />,
            testId: 'feed-mark-all-read',
            section: 'primary',
            toolbar: 'button',
            variant: 'outline',
            disabled: !hasUnread || markRead.isPending,
            onClick: markAllRead,
          },
          {
            id: 'refresh',
            label: 'Refresh feed',
            icon: <RefreshCwIcon className={cn('size-3.5', refreshing && 'animate-spin')} />,
            testId: 'feed-refresh',
            section: 'secondary',
            toolbar: 'icon',
            variant: 'outline',
            onClick: () => {
              void entriesResult.refetch();
              void feedsResult.refetch();
            },
          },
          ...(feed.canEdit
            ? [
                {
                  id: 'settings',
                  label: 'Feed settings',
                  icon: <CogIcon className="size-3.5" />,
                  testId: 'feed-settings-open',
                  section: 'secondary' as const,
                  toolbar: 'icon' as const,
                  variant: 'outline' as const,
                  onClick: openSettings,
                },
              ]
            : []),
        ]}
      />
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pt-4 pb-6 sm:px-4">
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
          <FeedTimeline
            key={feedId}
            orgId={orgId}
            feedId={feedId}
            feed={feed}
            entriesResult={entriesResult}
            onEditRules={openSettings}
          />
        </div>
      </div>
    </div>
  );
}
