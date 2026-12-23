import { describe, expect, test } from 'bun:test';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import { MemoryActorStore } from '../actors/actor-directory.fixture.ts';
import {
  type NotificationFanOutInput,
  NotificationService,
} from '../notifications/notification.service.ts';
import { ThreadMentionNotifier } from './thread-mention.notifier.ts';

const ORG = 'org-1';

function actor(id: string, kind: 'user' | 'agent'): ActorRecord {
  const now = '2026-01-01T00:00:00.000Z';
  return {
    id,
    orgId: ORG,
    kind,
    refId: id,
    displayName: id,
    handle: id,
    avatar: null,
    color: null,
    status: 'active',
    listed: true,
    createdAt: now,
    updatedAt: now,
  };
}

function harness() {
  const actors = new MemoryActorStore();
  actors.rows.set('user-1', actor('user-1', 'user'));
  actors.rows.set('agent-1', actor('agent-1', 'agent'));
  const calls: NotificationFanOutInput[] = [];
  const notifications = Object.create(NotificationService.prototype) as NotificationService;
  notifications.notify = async (input) => {
    calls.push(input);
    return {
      delivered: input.recipientActorIds.length,
      duplicates: 0,
      failed: 0,
      truncated: false,
      orgNotice: false,
      notificationIds: input.recipientActorIds.map(() => crypto.randomUUID()),
    };
  };
  const notifier = new ThreadMentionNotifier(actors, notifications, {
    child: () => ({ warn: () => {} }),
  } as never);
  return { notifier, calls };
}

describe('ThreadMentionNotifier', () => {
  test('notifies people with a message-scoped dedupe key and skips agents', async () => {
    const { notifier, calls } = harness();
    await notifier.notify({
      orgId: ORG,
      thread: { id: 'thread-1', title: 'Team chat' },
      messageId: 'thread-1:7',
      mentionedActorIds: ['user-1', 'agent-1'],
      authorName: 'Alice',
      text: 'please review',
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      kind: 'mention',
      sourceKind: 'thread',
      sourceId: 'thread-1',
      dedupeKey: 'mention:thread-1:7:user-1',
      recipientActorIds: ['user-1'],
      title: 'Alice mentioned you in “Team chat”',
    });
  });

  test('an explicit mention notifies even when the thread is muted for the recipient', async () => {
    const { notifier, calls } = harness();
    await notifier.notify({
      orgId: ORG,
      thread: { id: 'thread-1', title: 'Muted chat' },
      messageId: 'thread-1:8',
      mentionedActorIds: ['user-1'],
      authorName: 'Alice',
      text: 'ping',
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.recipientActorIds).toEqual(['user-1']);
  });
});
