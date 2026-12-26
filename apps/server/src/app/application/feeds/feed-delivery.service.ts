import { Inject, Injectable, Logger } from '@harnesys/brix';
import type { NotificationField } from '@harnesys/contracts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { isActivePerson } from '../../domain/approval/approval-eligibility.ts';
import type { FeedRecord } from '../../domain/feeds/feed.ts';
import type { FeedDeliveryInput } from '../../domain/feeds/feed-delivery.port.ts';
import { FeedDeliveryPort } from '../../domain/feeds/feed-delivery.port.ts';
import { FeedStorePort } from '../../domain/feeds/feed-store.port.ts';
import { NotificationPreferenceStorePort } from '../../domain/notifications/notification-preference-store.port.ts';
import { NotificationService } from '../notifications/notification.service.ts';

const NOTIFICATION_BODY_MAX = 400;
const NOTIFICATION_FIELD_MAX = 200;

@Injectable()
export class FeedDeliveryService extends FeedDeliveryPort {
  private readonly log: Logger;

  constructor(
    private readonly store: FeedStorePort,
    private readonly actors: ActorDirectoryPort,
    private readonly preferences: NotificationPreferenceStorePort,
    private readonly notifications: NotificationService,
    @Inject(Logger) logger: Logger,
  ) {
    super();
    this.log = logger.child('feed-delivery');
  }

  override async entryPublished(input: FeedDeliveryInput): Promise<void> {
    try {
      await this.deliver(input);
    } catch (error) {
      this.log.warn(
        {
          orgId: input.orgId,
          entryId: input.entry.id,
          eventType: input.entry.eventType,
          error: error instanceof Error ? error.message : String(error),
        },
        'feed entry notification delivery failed',
      );
    }
  }

  private async deliver(input: FeedDeliveryInput): Promise<void> {
    const isDigest = input.entry.eventType === 'digest.daily';
    if (!isDigest && input.feeds.length === 0) {
      return;
    }
    const actors = activeUserActors(await this.actors.listAll(input.orgId));
    const recipients: string[] = [];
    for (const actor of actors) {
      if (await this.isRecipient(input, actor, isDigest)) {
        recipients.push(actor.id);
      }
    }
    if (recipients.length === 0) {
      return;
    }
    const result = await this.notifications.notify({
      orgId: input.orgId,
      kind: 'feed',
      sourceKind: 'feed',
      sourceId: input.entry.id,
      title: clip(input.entry.title, NOTIFICATION_FIELD_MAX),
      text: notificationText(input),
      fieldsForActor: (actorId) => notificationFields(input, feedForActor(input.feeds, actorId)),
      recipientActorIds: recipients,
      dedupeKey: `feed-entry:${input.entry.id}`,
    });
    if (result.failed > 0) {
      this.log.warn(
        {
          orgId: input.orgId,
          entryId: input.entry.id,
          eventType: input.entry.eventType,
          failed: result.failed,
          delivered: result.delivered,
        },
        'feed entry notification delivery partially failed',
      );
    }
  }

  private async isRecipient(
    input: FeedDeliveryInput,
    actor: ActorRecord,
    isDigest: boolean,
  ): Promise<boolean> {
    if (input.entry.actorKind === 'user' && input.entry.actorId === actor.id) {
      return false;
    }
    if (!isDigest) {
      const subscribed = await this.subscribedFeeds(input.orgId, actor.id, input.feeds);
      if (subscribed.length === 0) {
        return false;
      }
    }
    const preferences = await this.preferences.listForActor(input.orgId, actor.id);
    return preferences.some((preference) => preference.enabledKinds.includes('feed'));
  }

  private async subscribedFeeds(
    orgId: string,
    actorId: string,
    feeds: readonly FeedRecord[],
  ): Promise<FeedRecord[]> {
    const personal = feeds.filter(
      (feed) => feed.visibility === 'personal' && feed.ownerActorId === actorId,
    );
    const orgFeeds = feeds.filter((feed) => feed.visibility === 'org');
    if (orgFeeds.length === 0) {
      return personal;
    }
    const prefs = await this.store.findFeedPrefs(orgId, actorId);
    const hidden = new Set(prefs?.hiddenFeedIds ?? []);
    return [...personal, ...orgFeeds.filter((feed) => !hidden.has(feed.id))];
  }
}

function activeUserActors(actors: readonly ActorRecord[]): ActorRecord[] {
  const seen = new Set<string>();
  const result: ActorRecord[] = [];
  for (const actor of actors) {
    if (!isActivePerson(actor) || seen.has(actor.id)) {
      continue;
    }
    seen.add(actor.id);
    result.push(actor);
  }
  return result;
}

function notificationText(input: FeedDeliveryInput): string {
  const body = input.entry.body.trim();
  if (body.length > 0) {
    return clip(body, NOTIFICATION_BODY_MAX);
  }
  return clip(`${input.entry.actorLabel} · ${input.entry.eventType}`, NOTIFICATION_BODY_MAX);
}

function feedForActor(feeds: readonly FeedRecord[], actorId: string): FeedRecord | undefined {
  return (
    feeds.find((feed) => feed.visibility === 'org') ??
    feeds.find((feed) => feed.visibility === 'personal' && feed.ownerActorId === actorId)
  );
}

function notificationFields(
  input: FeedDeliveryInput,
  feed: FeedRecord | undefined,
): NotificationField[] {
  const fields: NotificationField[] = [
    { label: 'Event', value: clip(input.entry.eventType, NOTIFICATION_FIELD_MAX) },
    { label: 'Severity', value: input.entry.severity },
  ];
  if (input.entry.actorLabel.trim().length > 0) {
    fields.push({
      label: 'Actor',
      value: clip(input.entry.actorLabel, NOTIFICATION_FIELD_MAX),
    });
  }
  if (feed !== undefined) {
    fields.push({
      label: 'Feed',
      value: clip(feed.name, NOTIFICATION_FIELD_MAX),
      href: `/o/${input.orgId}/feed/${feed.id}`,
    });
  } else {
    fields.push({
      label: 'Open',
      value: 'Activity feeds',
      href: `/o/${input.orgId}/`,
    });
  }
  return fields;
}

function clip(value: string, max: number): string {
  const trimmed = value.trim();
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, Math.max(0, max - 1))}…`;
}
