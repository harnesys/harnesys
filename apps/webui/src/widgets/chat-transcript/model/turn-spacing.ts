import type { FeedSegment } from '@/entities/session';
import { wakeViewOf } from './wake-view';

export function isWakeSegment(segment: FeedSegment | undefined): boolean {
  if (segment?.kind !== 'user') {
    return false;
  }
  return wakeViewOf(segment.event.text ?? '', segment.event.origin) !== null;
}

export function segmentSpacing(
  prev: FeedSegment | undefined,
  curr: FeedSegment,
): string | undefined {
  if (!prev) {
    return undefined;
  }
  if (isWakeSegment(prev) || isWakeSegment(curr)) {
    return 'mt-7';
  }
  if (prev.kind === 'user' || curr.kind === 'user') {
    return 'mt-5';
  }
  if (prev.kind === 'activity' && curr.kind !== 'activity') {
    return 'mt-4';
  }
  return 'mt-3';
}

export function pendingReplySpacing(lastSegment: FeedSegment | undefined): string {
  if (isWakeSegment(lastSegment)) {
    return 'mt-7 min-w-0';
  }
  return lastSegment?.kind === 'user' ? 'mt-5 min-w-0' : 'min-w-0';
}
