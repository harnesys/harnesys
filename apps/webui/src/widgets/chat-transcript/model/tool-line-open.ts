import type { MapInfo } from '@/entities/session';
import type { FeedDetailMode } from '@/shared/lib/chat-preferences';
import { isAutoOpen } from './feed-detail-open';

export function toolInputVisible(hasInput: boolean, canExpand: boolean): boolean {
  return hasInput && canExpand;
}

export function autoOpenToolLine({
  expandedByDefault,
  canExpand,
  feedDetail,
  live,
  map,
  hasArtifact,
  hasEvalLinks,
}: {
  expandedByDefault: boolean;
  canExpand: boolean;
  feedDetail: FeedDetailMode;
  live: boolean;
  map: MapInfo | undefined;
  hasArtifact: boolean;
  hasEvalLinks: boolean;
}): boolean {
  if (expandedByDefault) {
    return true;
  }
  return (
    canExpand &&
    (isAutoOpen(feedDetail, live) ||
      (feedDetail !== 'manual' && Boolean(map)) ||
      hasArtifact ||
      hasEvalLinks)
  );
}

export function shouldLoadFullEvent(
  hidden: boolean,
  expanded: boolean,
  autoOpen: boolean,
  truncatedSeq: number | undefined,
  threadId: string | undefined,
): boolean {
  return !hidden && (expanded || autoOpen) && truncSeqOk(truncatedSeq, threadId);
}

function truncSeqOk(truncatedSeq: number | undefined, threadId: string | undefined): boolean {
  return truncatedSeq !== undefined && threadId !== undefined;
}
