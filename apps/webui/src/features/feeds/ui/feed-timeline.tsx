import type { Feed, FeedEntry, ListFeedEntriesResponse } from '@harnesys/contracts';
import type { UseQueryResult } from '@tanstack/react-query';
import { PlusIcon, RssIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { fetchFeedEntries } from '@/shared/api/feeds';
import { Button } from '@/shared/ui/button';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/shared/ui/empty';
import { Spinner } from '@/shared/ui/spinner';
import { toast } from '@/shared/ui/toast';
import { useMarkFeedRead } from '../feeds-queries';
import { groupEntriesByDay } from '../model/feed-day-groups';
import { feedErrorMessage } from '../model/feed-errors';
import { FeedEntryCard } from './feed-entry-card';

export function FeedTimeline({
  orgId,
  feedId,
  feed,
  entriesResult,
  onEditRules,
}: {
  orgId: string;
  feedId: string;
  feed: Feed;
  entriesResult: UseQueryResult<ListFeedEntriesResponse, Error>;
  onEditRules: () => void;
}) {
  const markRead = useMarkFeedRead(orgId, feedId);
  const timeZone = useOrgTimeZone();
  const [olderEntries, setOlderEntries] = useState<FeedEntry[]>([]);
  const [olderCursor, setOlderCursor] = useState<string | null | undefined>(undefined);
  const [loadingMore, setLoadingMore] = useState(false);
  const lastAutoReadRef = useRef<string | null>(null);

  const markReadMutate = markRead.mutate;
  const latestEntryId = entriesResult.data?.items[0]?.id;
  const unreadCount = feed.unreadCount;
  useEffect(() => {
    if (!entriesResult.isSuccess || !latestEntryId || unreadCount <= 0) {
      return;
    }
    const key = `${feedId}:${latestEntryId}`;
    if (lastAutoReadRef.current === key) {
      return;
    }
    lastAutoReadRef.current = key;
    markReadMutate(latestEntryId);
  }, [entriesResult.isSuccess, latestEntryId, unreadCount, feedId, markReadMutate]);

  const firstPageItems = entriesResult.data?.items;
  const allEntries = useMemo(() => {
    const seen = new Set<string>();
    const result: FeedEntry[] = [];
    for (const entry of [...(firstPageItems ?? []), ...olderEntries]) {
      if (seen.has(entry.id)) {
        continue;
      }
      seen.add(entry.id);
      result.push(entry);
    }
    return result;
  }, [firstPageItems, olderEntries]);
  const groups = useMemo(() => groupEntriesByDay(allEntries, timeZone), [allEntries, timeZone]);
  const nextCursor =
    olderCursor === undefined ? (entriesResult.data?.nextCursor ?? null) : olderCursor;

  const loadMore = async (): Promise<void> => {
    if (!nextCursor || loadingMore) {
      return;
    }
    setLoadingMore(true);
    try {
      const page = await fetchFeedEntries(orgId, feedId, { cursor: nextCursor });
      setOlderEntries((prev) => {
        const seen = new Set(prev.map((entry) => entry.id));
        return [...prev, ...page.items.filter((entry) => !seen.has(entry.id))];
      });
      setOlderCursor(page.nextCursor);
    } catch (error) {
      toast.add({
        title: 'Could not load older entries',
        description: feedErrorMessage(error, 'Request failed'),
        type: 'error',
      });
    } finally {
      setLoadingMore(false);
    }
  };

  let body: React.ReactNode;
  if (entriesResult.isPending) {
    body = (
      <div className="flex items-center justify-center py-10">
        <Spinner className="size-5 text-muted-foreground" />
      </div>
    );
  } else if (entriesResult.isError) {
    body = (
      <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-border border-dashed p-6 text-center">
        <p className="text-muted-foreground text-sm">
          {feedErrorMessage(entriesResult.error, 'Failed to load entries')}
        </p>
        <Button variant="outline" size="sm" onClick={() => void entriesResult.refetch()}>
          Retry
        </Button>
      </div>
    );
  } else if (allEntries.length === 0) {
    body = (
      <Empty className="border border-border border-dashed" data-testid="feed-empty">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <RssIcon className="size-4" aria-hidden />
          </EmptyMedia>
          <EmptyTitle>No activity in this feed yet</EmptyTitle>
          <EmptyDescription>
            This feed currently matches nothing. Edit its rules to widen the filter, or wait for
            matching activity to arrive.
          </EmptyDescription>
        </EmptyHeader>
        {feed.canEdit ? (
          <Button variant="outline" size="sm" className="gap-1.5" onClick={onEditRules}>
            <PlusIcon className="size-3.5" />
            Edit feed rules
          </Button>
        ) : null}
      </Empty>
    );
  } else {
    body = (
      <div className="flex flex-col gap-7" data-testid="feed-entries">
        {groups.map((group) => (
          <section key={group.key} className="flex flex-col gap-3">
            <div className="flex items-center gap-3" data-testid="feed-day-divider">
              <span className="shrink-0 rounded-full border border-border/70 bg-card px-2.5 py-0.5 font-medium text-[11px] text-muted-foreground leading-4">
                {group.label}
              </span>
              <span className="h-px flex-1 bg-border/70" />
            </div>
            <div className="flex flex-col gap-3">
              {group.entries.map((entry) => (
                <FeedEntryCard key={entry.id} entry={entry} orgId={orgId} />
              ))}
            </div>
          </section>
        ))}
        {nextCursor ? (
          <div className="flex justify-center pt-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loadingMore}
              onClick={() => void loadMore()}
              data-testid="feed-load-more"
            >
              {loadingMore ? <Spinner className="size-3.5" /> : null}
              {loadingMore ? 'Loading…' : 'Load more'}
            </Button>
          </div>
        ) : null}
      </div>
    );
  }
  return <>{body}</>;
}
