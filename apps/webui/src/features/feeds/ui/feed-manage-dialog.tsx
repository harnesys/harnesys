import type { Feed, UpdateFeedPreferencesBody } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { ArrowDownIcon, ArrowUpIcon } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useOrgId } from '@/shared/config/location';
import { entityColorTintClass, entityColorTintStyle } from '@/shared/lib/entity-colors';
import { cn } from '@/shared/lib/utils';
import { type DialogComponentProps, dialog } from '@/shared/services/overlay';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { DialogFooter } from '@/shared/ui/dialog';
import { Spinner } from '@/shared/ui/spinner';
import { toast } from '@/shared/ui/toast';
import { feedsQuery, useUpdateFeedPreferences } from '../feeds-queries';
import { feedErrorMessage } from '../model/feed-errors';
import { resolveFeedIcon } from '../model/feed-icons';
import { moveFeed, setFeedSubscribed } from '../model/feed-manage';

export interface FeedManageResult {
  action: 'saved';
}

export function openFeedManageDialog() {
  return dialog.open(FeedManageDialog, {
    title: 'Manage feeds',
    description: 'Choose which shared feeds appear in the rail and arrange their order.',
    className: 'sm:max-w-lg',
    testId: 'feed-manage-dialog',
  });
}

export function FeedManageDialog({ onResolve }: DialogComponentProps<FeedManageResult>) {
  const orgId = useOrgId() ?? '';
  const feedsResult = useQuery(feedsQuery(orgId));
  const update = useUpdateFeedPreferences(orgId);
  const [feeds, setFeeds] = useState<Feed[] | null>(null);
  const [hiddenFeedIds, setHiddenFeedIds] = useState<string[] | null>(null);

  const orderedFeeds = feeds ?? feedsResult.data ?? [];
  const hiddenIds =
    hiddenFeedIds ??
    orderedFeeds
      .filter((feed) => feed.visibility === 'org' && !feed.subscribed)
      .map((feed) => feed.id);
  const saving = update.isPending;
  const canSave = orderedFeeds.length > 0 && !saving;

  const save = (): void => {
    if (!canSave) {
      return;
    }
    const body: UpdateFeedPreferencesBody = {
      orderedFeedIds: orderedFeeds.map((feed) => feed.id),
      hiddenFeedIds: hiddenIds,
    };
    update.mutate(body, {
      onSuccess: () => onResolve?.({ action: 'saved' }),
      onError: (error) =>
        toast.add({
          title: 'Could not save feed preferences',
          description: feedErrorMessage(error, 'Request failed'),
          type: 'error',
        }),
    });
  };

  let content: ReactNode;
  if (feedsResult.isPending && feeds === null) {
    content = (
      <div className="flex items-center justify-center py-8">
        <Spinner className="size-4 text-muted-foreground" />
      </div>
    );
  } else if (feedsResult.isError && feeds === null) {
    content = (
      <p className="py-4 text-center text-muted-foreground text-sm">
        {feedErrorMessage(feedsResult.error, 'Could not load feeds')}
      </p>
    );
  } else if (orderedFeeds.length === 0) {
    content = (
      <p className="py-4 text-center text-muted-foreground text-sm">
        No feeds yet. Create a feed to see it here.
      </p>
    );
  } else {
    content = (
      <ul className="space-y-1.5" data-testid="feed-manage-list">
        {orderedFeeds.map((feed, index) => {
          const FeedIcon = resolveFeedIcon(feed.icon);
          const isPersonal = feed.visibility === 'personal';
          const subscribed = isPersonal || !hiddenIds.includes(feed.id);
          const checkboxId = `feed-manage-subscribe-${feed.id}`;
          return (
            <li
              key={feed.id}
              className="flex items-center gap-2 rounded-lg border border-border bg-card px-2.5 py-2"
              data-testid={`feed-manage-row-${feed.id}`}
            >
              <span
                className={cn(
                  'inline-flex size-7 shrink-0 items-center justify-center rounded-lg',
                  entityColorTintClass(feed.color),
                )}
                style={entityColorTintStyle(feed.color)}
              >
                <FeedIcon className="size-4" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium text-sm">{feed.name}</div>
                {isPersonal ? (
                  <Badge variant="outline" className="mt-0.5 h-4 px-1 text-[10px]">
                    Personal
                  </Badge>
                ) : (
                  <span className="text-[11px] text-muted-foreground">Shared with org</span>
                )}
              </div>
              {isPersonal ? null : (
                <div className="flex shrink-0 items-center gap-1.5">
                  <Checkbox
                    id={checkboxId}
                    checked={subscribed}
                    data-testid={`feed-manage-subscribe-${feed.id}`}
                    onCheckedChange={(checked) =>
                      setHiddenFeedIds(setFeedSubscribed(hiddenIds, feed, checked === true))
                    }
                  />
                  <label htmlFor={checkboxId} className="cursor-pointer text-xs">
                    Subscribed
                  </label>
                </div>
              )}
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  disabled={index === 0}
                  aria-label={`Move ${feed.name} up`}
                  data-testid={`feed-manage-up-${feed.id}`}
                  onClick={() => setFeeds(moveFeed(orderedFeeds, feed.id, 'up'))}
                >
                  <ArrowUpIcon className="size-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  disabled={index === orderedFeeds.length - 1}
                  aria-label={`Move ${feed.name} down`}
                  data-testid={`feed-manage-down-${feed.id}`}
                  onClick={() => setFeeds(moveFeed(orderedFeeds, feed.id, 'down'))}
                >
                  <ArrowDownIcon className="size-3.5" />
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="min-h-0 flex-1 overflow-y-auto pr-1">{content}</div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onResolve?.()} disabled={saving}>
          Cancel
        </Button>
        <Button type="button" disabled={!canSave} onClick={save} data-testid="feed-manage-save">
          Save
        </Button>
      </DialogFooter>
    </div>
  );
}
