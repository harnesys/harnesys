import { describe, expect, test } from 'bun:test';
import type { NotificationRecord } from '@harnesys/contracts';
import type { EventsWatchAudience } from '../../domain/events-watch/events-watch-audience.ts';
import type { EventsWatchSubscription } from '../../domain/events-watch/events-watch-hub.port.ts';
import { EventsWatchHubPort } from '../../domain/events-watch/events-watch-hub.port.ts';
import { publishNotificationFrame } from './events-watch.notification.ts';

class RecordingHub extends EventsWatchHubPort {
  readonly published: Array<{ orgId: string; topic: string; audience?: EventsWatchAudience }> = [];

  publish(orgId: string, topic: string, _data: unknown, audience?: EventsWatchAudience): void {
    this.published.push({ orgId, topic, audience });
  }

  subscribe(): EventsWatchSubscription {
    return { drain: () => [], close: () => {} };
  }

  resync(): void {}
}

function notification(recipientActorId: string | null): NotificationRecord {
  return {
    id: crypto.randomUUID(),
    orgId: 'org-1',
    channel: 'inbox',
    title: 'Assigned',
    text: 'Open the issue',
    fields: [],
    readAt: null,
    createdAt: '2026-12-03T00:00:00.000Z',
    instanceId: null,
    recipientActorId,
    kind: 'assignment',
    sourceKind: 'issue',
    sourceId: 'issue-1',
    deliveredAt: null,
    archivedAt: null,
  };
}

describe('publishNotificationFrame', () => {
  test('a personal notification is published for the recipient actor only', () => {
    const hub = new RecordingHub();
    publishNotificationFrame(hub, 'org-1', {
      type: 'created',
      notification: notification('actor-a'),
    });
    expect(hub.published).toEqual([
      {
        orgId: 'org-1',
        topic: 'notifications',
        audience: { kind: 'actors', actorIds: ['actor-a'] },
      },
    ]);
  });

  test('an org notice is published for the whole org', () => {
    const hub = new RecordingHub();
    publishNotificationFrame(hub, 'org-1', { type: 'created', notification: notification(null) });
    expect(hub.published).toEqual([
      { orgId: 'org-1', topic: 'notifications', audience: { kind: 'org' } },
    ]);
  });
});
