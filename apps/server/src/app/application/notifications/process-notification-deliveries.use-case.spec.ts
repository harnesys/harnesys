import { describe, expect, test } from 'bun:test';
import {
  NOTIFICATION_PUSH_CHANNEL,
  type NotificationKind,
  type NotificationSourceKind,
} from '@harnesys/contracts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import type { ApprovalRecord } from '../../domain/approval/approval.ts';
import type { ApprovalEligibilitySnapshot } from '../../domain/approval/approval-eligibility.ts';
import type { NotificationDeliveryJob } from '../../domain/notifications/notification-delivery.ts';
import type { NotificationPreferenceRecord } from '../../domain/notifications/notification-preference.ts';
import type { PushSubscriptionRecord } from '../../domain/notifications/push-subscription.ts';
import type { UserNotificationChannelDescriptor } from '../../domain/notifications/user-notification-channel.ts';
import { ProcessNotificationDeliveriesUseCase } from './process-notification-deliveries.use-case.ts';

const ORG = 'org-1';
const NOW = '2026-01-01T00:00:00.000Z';
const ALL_KINDS: NotificationKind[] = [
  'system',
  'assignment',
  'mention',
  'escalation',
  'structure',
  'agent',
  'approval',
  'workflow',
  'feed',
];

function makeActor(
  id: string,
  status: 'active' | 'departed',
  kind: 'user' | 'agent' = 'user',
): ActorRecord {
  return {
    id,
    orgId: ORG,
    kind,
    refId: id,
    displayName: id,
    handle: id,
    avatar: null,
    color: null,
    status,
    listed: true,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function makeJob(input: {
  id: string;
  actorId: string;
  channel: string;
  kind: NotificationKind;
  sourceKind?: NotificationSourceKind;
  sourceId?: string | null;
}): NotificationDeliveryJob {
  return {
    orgId: ORG,
    id: input.id,
    notificationId: input.kind === 'approval' ? null : `notif-${input.id}`,
    deliveryKey: `${input.kind}:${input.id}`,
    actorId: input.actorId,
    channel: input.channel,
    snapshot: {
      orgId: ORG,
      notificationId: `notif-${input.id}`,
      actorId: input.actorId,
      title: `Title ${input.id}`,
      text: `Body ${input.id}`,
      fields: [],
      kind: input.kind,
      sourceKind: input.sourceKind ?? (input.kind === 'approval' ? 'approval' : 'issue'),
      sourceId: input.sourceId ?? (input.kind === 'approval' ? 'approval-1' : 'source-1'),
      instanceId: null,
      createdAt: NOW,
    },
    attempts: 1,
    nextAttemptAt: NOW,
    lockedUntil: NOW,
    claimToken: `claim-${input.id}`,
    lastError: null,
    createdAt: NOW,
  };
}

interface HarnessOptions {
  jobs: NotificationDeliveryJob[];
  actors: Map<string, ActorRecord>;
  canDecide?: boolean;
}

function buildHarness(options: HarnessOptions) {
  const dropped: Array<{ id: string; reason: string }> = [];
  const completed: string[] = [];
  const pushSent: Array<{ actorId: string; kind: NotificationKind }> = [];
  const addonDelivered: Array<{ actorId: string; channelKind: string; kind: NotificationKind }> =
    [];
  const actorLookups: string[] = [];

  const subscriptionFor = (actorId: string): PushSubscriptionRecord => ({
    orgId: ORG,
    id: `sub-${actorId}`,
    actorId,
    endpoint: `https://push.example/${actorId}`,
    p256dh: 'p256dh-key',
    auth: 'auth-key',
    expirationTime: null,
    deviceLabel: null,
    createdAt: NOW,
    updatedAt: NOW,
    rotateTokenHash: null,
  });

  const preferenceFor = (actorId: string, channel: string): NotificationPreferenceRecord => ({
    orgId: ORG,
    actorId,
    channel,
    enabledKinds: ALL_KINDS,
    config: channel === NOTIFICATION_PUSH_CHANNEL ? {} : { chatId: `chat-${actorId}` },
    updatedAt: NOW,
  });

  const telegramDescriptor: UserNotificationChannelDescriptor = {
    kind: 'telegram-user',
    title: 'Telegram',
    source: 'addon',
    addonId: 'harnesys.telegram-bot',
    connection: { required: true, connected: true, label: 'telegram-bot' },
    configFields: [{ key: 'chatId', label: 'Chat ID', type: 'text', required: true }],
  };

  const pendingApproval = {
    id: 'approval-1',
    status: 'pending',
    archivedAt: null,
  } as ApprovalRecord;

  const useCase = new ProcessNotificationDeliveriesUseCase(
    {
      get: async (_orgId: string, actorId: string, channel: string) =>
        preferenceFor(actorId, channel),
    } as never,
    {
      listForActor: async (_orgId: string, actorId: string) => [subscriptionFor(actorId)],
      deleteByIds: async () => 0,
    } as never,
    {
      claimDue: async () => options.jobs,
      renewLease: async () => true,
      complete: async (_orgId: string, id: string) => {
        completed.push(id);
        return true;
      },
      drop: async (_orgId: string, id: string, _claimToken: string, reason: string) => {
        dropped.push({ id, reason });
        return true;
      },
      reschedule: async () => true,
    } as never,
    {
      get: async () => pendingApproval,
    } as never,
    {
      snapshot: async () => ({}) as ApprovalEligibilitySnapshot,
      canDecideWith: () => options.canDecide ?? true,
    } as never,
    {
      findById: async (_orgId: string, actorId: string) => {
        actorLookups.push(actorId);
        return options.actors.get(actorId) ?? null;
      },
    } as never,
    {
      createSweepCache: () => ({ actors: new Map(), approvalCounts: new Map() }),
      forActor: async () => 1,
    } as never,
    {
      send: async (
        subscription: PushSubscriptionRecord,
        payload: { data: { kind: NotificationKind } },
      ) => {
        pushSent.push({ actorId: subscription.actorId, kind: payload.data.kind });
        return { outcome: 'sent', retryable: false };
      },
    } as never,
    {
      list: async () => [telegramDescriptor],
    } as never,
    {
      deliver: async (input: {
        channelKind: string;
        snapshot: { actorId: string; kind: NotificationKind };
      }) => {
        addonDelivered.push({
          actorId: input.snapshot.actorId,
          channelKind: input.channelKind,
          kind: input.snapshot.kind,
        });
        return { outcome: 'delivered', retryable: false };
      },
    } as never,
    {
      child: () => ({ info: () => {}, warn: () => {}, error: () => {}, debug: () => {} }),
    } as never,
  );

  return { useCase, dropped, completed, pushSent, addonDelivered, actorLookups };
}

describe('ProcessNotificationDeliveriesUseCase', () => {
  test('drops non-approval and approval jobs for departed actors across Web Push and add-on channels', async () => {
    const actors = new Map<string, ActorRecord>([
      ['actor-departed', makeActor('actor-departed', 'departed')],
    ]);
    const specs: Array<{ kind: NotificationKind; sourceKind: NotificationSourceKind }> = [
      { kind: 'mention', sourceKind: 'thread' },
      { kind: 'escalation', sourceKind: 'issue' },
      { kind: 'assignment', sourceKind: 'issue' },
      { kind: 'feed', sourceKind: 'feed' },
      { kind: 'approval', sourceKind: 'approval' },
    ];
    const channels = [NOTIFICATION_PUSH_CHANNEL, 'telegram-user'];
    const jobs = channels.flatMap((channel) =>
      specs.map((spec) =>
        makeJob({
          id: `${spec.kind}-${channel}`,
          actorId: 'actor-departed',
          channel,
          kind: spec.kind,
          sourceKind: spec.sourceKind,
        }),
      ),
    );

    const harness = buildHarness({ jobs, actors });
    const summary = await harness.useCase.execute({ orgId: ORG });

    expect(summary).toEqual({
      claimed: jobs.length,
      completed: 0,
      rescheduled: 0,
      dropped: jobs.length,
    });
    expect(harness.dropped).toEqual(
      jobs.map((job) => ({ id: job.id, reason: 'actor_not_active' })),
    );
    expect(harness.pushSent).toEqual([]);
    expect(harness.addonDelivered).toEqual([]);
    expect(harness.actorLookups).toEqual(['actor-departed']);
  });

  test('drops jobs for missing or non-user actors with actor_not_active', async () => {
    const actors = new Map<string, ActorRecord>([
      ['actor-agent', makeActor('actor-agent', 'active', 'agent')],
    ]);
    const jobs: NotificationDeliveryJob[] = [
      makeJob({
        id: 'j-missing-push',
        actorId: 'actor-missing',
        channel: NOTIFICATION_PUSH_CHANNEL,
        kind: 'mention',
        sourceKind: 'thread',
      }),
      makeJob({
        id: 'j-missing-tg',
        actorId: 'actor-missing',
        channel: 'telegram-user',
        kind: 'approval',
        sourceKind: 'approval',
      }),
      makeJob({
        id: 'j-agent-push',
        actorId: 'actor-agent',
        channel: NOTIFICATION_PUSH_CHANNEL,
        kind: 'assignment',
        sourceKind: 'issue',
      }),
    ];

    const harness = buildHarness({ jobs, actors });
    const summary = await harness.useCase.execute({ orgId: ORG });

    expect(summary).toEqual({ claimed: 3, completed: 0, rescheduled: 0, dropped: 3 });
    expect(harness.dropped).toEqual([
      { id: 'j-missing-push', reason: 'actor_not_active' },
      { id: 'j-missing-tg', reason: 'actor_not_active' },
      { id: 'j-agent-push', reason: 'actor_not_active' },
    ]);
    expect(harness.pushSent).toEqual([]);
    expect(harness.addonDelivered).toEqual([]);
  });

  test('still delivers Web Push and add-on notifications to active persons', async () => {
    const actors = new Map<string, ActorRecord>([
      ['actor-active', makeActor('actor-active', 'active')],
    ]);
    const jobs: NotificationDeliveryJob[] = [
      makeJob({
        id: 'j-mention-push',
        actorId: 'actor-active',
        channel: NOTIFICATION_PUSH_CHANNEL,
        kind: 'mention',
        sourceKind: 'thread',
      }),
      makeJob({
        id: 'j-approval-push',
        actorId: 'actor-active',
        channel: NOTIFICATION_PUSH_CHANNEL,
        kind: 'approval',
        sourceKind: 'approval',
      }),
      makeJob({
        id: 'j-escalation-tg',
        actorId: 'actor-active',
        channel: 'telegram-user',
        kind: 'escalation',
        sourceKind: 'issue',
      }),
      makeJob({
        id: 'j-approval-tg',
        actorId: 'actor-active',
        channel: 'telegram-user',
        kind: 'approval',
        sourceKind: 'approval',
      }),
    ];

    const harness = buildHarness({ jobs, actors });
    const summary = await harness.useCase.execute({ orgId: ORG });

    expect(summary).toEqual({ claimed: 4, completed: 4, rescheduled: 0, dropped: 0 });
    expect(harness.completed).toEqual([
      'j-mention-push',
      'j-approval-push',
      'j-escalation-tg',
      'j-approval-tg',
    ]);
    expect(harness.pushSent).toEqual([
      { actorId: 'actor-active', kind: 'mention' },
      { actorId: 'actor-active', kind: 'approval' },
    ]);
    expect(harness.addonDelivered).toEqual([
      { actorId: 'actor-active', channelKind: 'telegram-user', kind: 'escalation' },
      { actorId: 'actor-active', channelKind: 'telegram-user', kind: 'approval' },
    ]);
  });
});
