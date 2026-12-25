import type { Feed } from '@harnesys/contracts';

export function moveFeed(feeds: readonly Feed[], feedId: string, direction: 'up' | 'down'): Feed[] {
  const index = feeds.findIndex((feed) => feed.id === feedId);
  if (index < 0) {
    return [...feeds];
  }
  const target = direction === 'up' ? index - 1 : index + 1;
  if (target < 0 || target >= feeds.length) {
    return [...feeds];
  }
  const next = [...feeds];
  const [item] = next.splice(index, 1);
  if (item !== undefined) {
    next.splice(target, 0, item);
  }
  return next;
}

export function setFeedSubscribed(
  hiddenFeedIds: readonly string[],
  feed: Pick<Feed, 'id' | 'visibility'>,
  subscribed: boolean,
): string[] {
  if (feed.visibility === 'personal') {
    return [...hiddenFeedIds];
  }
  if (subscribed) {
    return hiddenFeedIds.filter((id) => id !== feed.id);
  }
  return hiddenFeedIds.includes(feed.id) ? [...hiddenFeedIds] : [...hiddenFeedIds, feed.id];
}
