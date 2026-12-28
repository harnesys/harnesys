import { describe, expect, test } from 'bun:test';
import type { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { ApprovalRecord } from '../../domain/approval/approval.ts';
import type { ApprovalAuthorityPort } from '../../domain/approval/approval-authority.port.ts';
import type { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import type { NotificationDeliveryJob } from '../../domain/notifications/notification-delivery.ts';
import { approvalDeliveryDropReason } from './approval-delivery.guard.ts';
import { createNotificationUnreadSweepCache } from './notification-unread.service.ts';

function approvalJob(): NotificationDeliveryJob {
  return {
    orgId: 'org-1',
    id: 'job-1',
    notificationId: 'notification-1',
    deliveryKey: 'delivery-1',
    actorId: 'actor-1',
    channel: 'push',
    snapshot: {
      orgId: 'org-1',
      notificationId: 'notification-1',
      actorId: 'actor-1',
      title: 'Approval needed',
      text: '',
      fields: [],
      kind: 'approval',
      sourceKind: 'approval',
      sourceId: 'approval-1',
      instanceId: null,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    attempts: 1,
    nextAttemptAt: '2026-01-01T00:00:00.000Z',
    lockedUntil: '2026-01-01T00:00:00.000Z',
    claimToken: 'claim-1',
    lastError: null,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

const archivedApproval = {
  id: 'approval-1',
  status: 'pending',
  archivedAt: '2026-01-01T01:00:00.000Z',
} as ApprovalRecord;

describe('approvalDeliveryDropReason', () => {
  test('drops archived pending approvals with an explicit reason', async () => {
    const notUsed = (): never => {
      throw new Error('not used');
    };
    const approvals: ApprovalStorePort = {
      request: notUsed,
      decide: notUsed,
      list: notUsed,
      get: async () => archivedApproval,
      getByRunInterrupt: notUsed,
      markRunCancelled: notUsed,
      cancel: notUsed,
      listResumable: notUsed,
      markResumeApplied: notUsed,
      markResumeCancelled: notUsed,
      setArchived: notUsed,
    };
    const reason = await approvalDeliveryDropReason(
      approvals,
      {} as ApprovalAuthorityPort,
      {} as ActorDirectoryPort,
      approvalJob(),
      createNotificationUnreadSweepCache(),
    );
    expect(reason).toBe('approval_archived');
  });
});
