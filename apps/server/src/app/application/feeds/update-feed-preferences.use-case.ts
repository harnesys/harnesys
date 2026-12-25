import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { Feed, UpdateFeedPreferencesBody } from '@harnesys/contracts';
import { FeedStorePort } from '../../domain/feeds/feed-store.port.ts';
import { normalizeFeedPreferenceIds, validateFeedPreferenceIds } from './feed-preferences.ts';
import { ListFeedsUseCase } from './list-feeds.use-case.ts';

export interface UpdateFeedPreferencesRequest {
  orgId: string;
  actorId: string;
  canWrite: boolean;
  canManageShared: boolean;
  body: UpdateFeedPreferencesBody;
}

@Injectable()
export class UpdateFeedPreferencesUseCase {
  constructor(
    private readonly store: FeedStorePort,
    private readonly listFeeds: ListFeedsUseCase,
  ) {}

  async execute(request: UpdateFeedPreferencesRequest): Promise<Feed[]> {
    if (!request.canWrite) {
      throw new ForbiddenException('desk.write capability is required to update feed preferences');
    }
    const visible = await this.store.listFeeds(request.orgId, request.actorId);
    const existing = await this.store.findFeedPrefs(request.orgId, request.actorId);
    let orderedFeedIds = [...(existing?.orderedFeedIds ?? [])];
    let hiddenFeedIds = [...(existing?.hiddenFeedIds ?? [])];
    if (request.body.orderedFeedIds !== undefined) {
      const next = normalizeFeedPreferenceIds(request.body.orderedFeedIds);
      validateFeedPreferenceIds(visible, next, 'ordered');
      orderedFeedIds = next;
    }
    if (request.body.hiddenFeedIds !== undefined) {
      const next = normalizeFeedPreferenceIds(request.body.hiddenFeedIds);
      validateFeedPreferenceIds(visible, next, 'hidden');
      hiddenFeedIds = next;
    }
    await this.store.saveFeedPrefs(request.orgId, request.actorId, {
      orderedFeedIds,
      hiddenFeedIds,
      updatedAt: new Date().toISOString(),
    });
    return await this.listFeeds.execute({
      orgId: request.orgId,
      actorId: request.actorId,
      canWrite: request.canWrite,
      canManageShared: request.canManageShared,
    });
  }
}
