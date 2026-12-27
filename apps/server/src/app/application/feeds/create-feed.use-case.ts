import { randomUUID } from 'node:crypto';
import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { CreateFeedBody, Feed } from '@harnesys/contracts';
import { FeedNotifierPort } from '../../domain/feeds/feed-notifier.port.ts';
import { matchesFeedRule, normalizeFeedRule } from '../../domain/feeds/feed-rules.ts';
import { FeedStorePort } from '../../domain/feeds/feed-store.port.ts';
import { toFeedDto } from './feed.mapper.ts';
import { canEditFeed, summaryForFeed } from './feed-access.ts';
import { withFeedAudience } from './feed-notifications.ts';

const BACKFILL_ENTRY_LIMIT = 2000;

export interface CreateFeedRequest {
  orgId: string;
  actorId: string;
  canWrite: boolean;
  canManageShared: boolean;
  body: CreateFeedBody;
}

@Injectable()
export class CreateFeedUseCase {
  constructor(
    private readonly store: FeedStorePort,
    private readonly notifier: FeedNotifierPort,
  ) {}

  async execute(request: CreateFeedRequest): Promise<Feed> {
    const { body } = request;
    if (body.visibility === 'org' && !request.canManageShared) {
      throw new ForbiddenException('org.update capability is required to create shared feeds');
    }
    if (body.visibility === 'personal' && !request.canWrite) {
      throw new ForbiddenException('desk.write capability is required to create personal feeds');
    }
    const now = new Date().toISOString();
    const rules = normalizeFeedRule(body.rules);
    const record = await this.store.insertFeed({
      orgId: request.orgId,
      id: randomUUID(),
      name: body.name,
      description: body.description,
      icon: body.icon,
      color: body.color ?? null,
      visibility: body.visibility,
      ownerActorId: body.visibility === 'personal' ? request.actorId : null,
      rules,
      createdAt: now,
      updatedAt: now,
      archivedAt: null,
    });
    const recent = await this.store.listRecentEntries(request.orgId, BACKFILL_ENTRY_LIMIT);
    const matchedIds = recent
      .filter(
        (entry) =>
          matchesFeedRule(rules, entry.facets) &&
          (entry.targetFeedIds.length === 0 || entry.targetFeedIds.includes(record.id)),
      )
      .map((entry) => entry.id);
    await this.store.replaceFeedItems(request.orgId, record.id, matchedIds);
    const summary = await summaryForFeed(this.store, request.orgId, record.id, request.actorId);
    const editable = canEditFeed(record, request.actorId, {
      canWrite: request.canWrite,
      canManageShared: request.canManageShared,
    });
    const feed = toFeedDto(record, {
      canEdit: editable,
      canDelete: editable,
      subscribed: true,
      unreadCount: summary.unreadCount,
      lastEntryAt: summary.lastEntryAt,
    });
    this.notifier.changed({
      orgId: request.orgId,
      reason: 'feed-created',
      feed,
      ...withFeedAudience(record),
    });
    return feed;
  }
}
