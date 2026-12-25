import { ForbiddenException, Injectable, NotFoundException } from '@harnesys/brix';
import type { CreateFeedEntryBody, FeedEntry } from '@harnesys/contracts';
import { FeedStorePort } from '../../domain/feeds/feed-store.port.ts';
import { toFeedEntryDto } from './feed.mapper.ts';
import { requireVisibleFeed } from './feed-access.ts';
import { PublishFeedEntryUseCase } from './publish-feed-entry.use-case.ts';

export interface CreateFeedEntryRequest {
  orgId: string;
  feedId: string;
  actorId: string;
  actorKind: 'user';
  actorLabel: string;
  canWrite: boolean;
  body: CreateFeedEntryBody;
}

@Injectable()
export class CreateFeedEntryUseCase {
  constructor(
    private readonly store: FeedStorePort,
    private readonly publisher: PublishFeedEntryUseCase,
  ) {}

  async execute(request: CreateFeedEntryRequest): Promise<FeedEntry> {
    if (!request.canWrite) {
      throw new ForbiddenException('desk.write capability is required to post feed entries');
    }
    await requireVisibleFeed(this.store, request.orgId, request.feedId, request.actorId);
    const published = await this.publisher.execute({
      orgId: request.orgId,
      actorId: request.actorId,
      actorKind: request.actorKind,
      actorLabel: request.actorLabel,
      eventType: 'user.post',
      title: request.body.title,
      body: request.body.body,
      blocks: request.body.blocks,
      ...(request.body.severity !== undefined ? { severity: request.body.severity } : {}),
      tags: request.body.tags,
      facets: { actorId: request.actorId },
      targetFeedIds: [request.feedId],
    });
    const entry = await this.store.findEntry(request.orgId, published.entryId);
    if (entry === undefined) {
      throw new NotFoundException(`feed entry not found: ${published.entryId}`);
    }
    return toFeedEntryDto(entry);
  }
}
