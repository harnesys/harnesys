import type { FeedChangedReason } from '@harnesys/contracts';

export interface FeedChangedEvent {
  orgId: string;
  reason: FeedChangedReason;
  feedId: string | null;
  entryId: string | null;
}

export abstract class FeedNotifierPort {
  abstract changed(event: FeedChangedEvent): void;
}
