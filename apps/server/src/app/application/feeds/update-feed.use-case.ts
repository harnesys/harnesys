import { Injectable, NotFoundException } from '@harnesys/brix';
import type { Feed, FeedRule, FeedRuleMatcher, UpdateFeedBody } from '@harnesys/contracts';
import type { FeedPatch } from '../../domain/feeds/feed.ts';
import { FeedNotifierPort } from '../../domain/feeds/feed-notifier.port.ts';
import { matchesFeedRule, normalizeFeedRule } from '../../domain/feeds/feed-rules.ts';
import { FeedStorePort } from '../../domain/feeds/feed-store.port.ts';
import { toFeedDto } from './feed.mapper.ts';
import { assertFeedEditable, canEditFeed, requireFeed, summaryForFeed } from './feed-access.ts';
import { withFeedAudience } from './feed-notifications.ts';
import { isFeedSubscribed } from './feed-preferences.ts';

const BACKFILL_ENTRY_LIMIT = 2000;

export interface UpdateFeedRequest {
  orgId: string;
  feedId: string;
  actorId: string;
  canWrite: boolean;
  canManageShared: boolean;
  body: UpdateFeedBody;
}

@Injectable()
export class UpdateFeedUseCase {
  constructor(
    private readonly store: FeedStorePort,
    private readonly notifier: FeedNotifierPort,
  ) {}

  async execute(request: UpdateFeedRequest): Promise<Feed> {
    const existing = await requireFeed(this.store, request.orgId, request.feedId);
    assertFeedEditable(existing, request.actorId, {
      canWrite: request.canWrite,
      canManageShared: request.canManageShared,
    });
    const now = new Date().toISOString();
    const patch: FeedPatch = { updatedAt: now };
    if (request.body.name !== undefined) {
      patch.name = request.body.name;
    }
    if (request.body.description !== undefined) {
      patch.description = request.body.description;
    }
    if (request.body.icon !== undefined) {
      patch.icon = request.body.icon;
    }
    if (request.body.color !== undefined) {
      patch.color = request.body.color;
    }
    let rulesChanged = false;
    let nextRules: FeedRule | undefined;
    if (request.body.rules !== undefined) {
      nextRules = normalizeFeedRule(request.body.rules);
      if (ruleFingerprint(existing.rules) !== ruleFingerprint(nextRules)) {
        patch.rules = nextRules;
        rulesChanged = true;
      }
    }
    const updated = await this.store.updateFeed(request.orgId, request.feedId, patch);
    if (updated === undefined) {
      throw new NotFoundException(`feed not found: ${request.feedId}`);
    }
    if (rulesChanged && nextRules !== undefined) {
      const recent = await this.store.listRecentEntries(request.orgId, BACKFILL_ENTRY_LIMIT);
      const matchedIds = recent
        .filter(
          (entry) =>
            matchesFeedRule(nextRules, entry.facets) &&
            (entry.targetFeedIds.length === 0 || entry.targetFeedIds.includes(updated.id)),
        )
        .map((entry) => entry.id);
      await this.store.replaceFeedItems(request.orgId, updated.id, matchedIds);
    }
    const summary = await summaryForFeed(this.store, request.orgId, updated.id, request.actorId);
    const prefs = await this.store.findFeedPrefs(request.orgId, request.actorId);
    const editable = canEditFeed(updated, request.actorId, {
      canWrite: request.canWrite,
      canManageShared: request.canManageShared,
    });
    const feed = toFeedDto(updated, {
      canEdit: editable,
      canDelete: editable,
      subscribed: isFeedSubscribed(updated, prefs),
      unreadCount: summary.unreadCount,
      lastEntryAt: summary.lastEntryAt,
    });
    this.notifier.changed({
      orgId: request.orgId,
      reason: 'feed-updated',
      feed,
      rulesChanged,
      ...withFeedAudience(updated),
    });
    return feed;
  }
}

function ruleFingerprint(rule: FeedRule): string {
  const normalized = normalizeFeedRule(rule);
  const canonical = (matcher: FeedRuleMatcher) =>
    Object.entries(matcher)
      .map(([dimension, values]) => `${dimension}:${[...values].sort().join(',')}`)
      .sort()
      .join('|');
  return `${canonical(normalized.include)}#${canonical(normalized.exclude)}`;
}
