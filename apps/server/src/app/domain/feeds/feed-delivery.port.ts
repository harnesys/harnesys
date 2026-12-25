import type { FeedEntryRecord, FeedRecord } from './feed.ts';

export interface FeedDeliveryInput {
  orgId: string;
  entry: FeedEntryRecord;
  feeds: readonly FeedRecord[];
}

export abstract class FeedDeliveryPort {
  abstract entryPublished(input: FeedDeliveryInput): Promise<void>;
}
