import { describe, expect, test } from 'bun:test';
import { ForbiddenException } from '@harnesys/brix';
import { ApprovalForbidden } from '../../domain/approval/approval.error.ts';
import { NotificationNotFound } from '../../domain/notifications/notification.error.ts';
import { ApprovalAuthorityService } from '../approvals/approval-authority.service.ts';
import { SetApprovalArchiveUseCase } from '../approvals/set-approval-archive.use-case.ts';
import { ORG, principal, setup } from './inbox.service.fixture.ts';
import { SetInboxApprovalArchiveUseCase } from './set-inbox-approval-archive.use-case.ts';

describe('InboxService archive', () => {
  test('archived view returns archived notifications and approvals only and does not inflate unread', async () => {
    const { store, approvals, service, alice } = await setup();
    store.seed({
      id: 'active-note',
      title: 'Active note',
      recipientActorId: alice,
      createdAt: '2026-12-03T00:00:01.000Z',
    });
    store.seed({
      id: 'archived-note',
      title: 'Archived note',
      recipientActorId: alice,
      archivedAt: '2026-12-03T03:00:00.000Z',
      createdAt: '2026-12-03T00:00:02.000Z',
    });
    approvals.seed({
      id: 'approval-active',
      question: 'Active approval',
      targetActorId: alice,
      createdAt: '2026-12-03T00:00:03.000Z',
    });
    approvals.seed({
      id: 'approval-archived',
      question: 'Archived approval',
      targetActorId: alice,
      status: 'approved',
      archivedAt: '2026-12-03T03:00:00.000Z',
      createdAt: '2026-12-03T00:00:04.000Z',
    });
    const principalAlice = principal('alice', ['desk.read', 'desk.write']);

    const active = await service.list({
      principal: principalAlice,
      orgId: ORG,
      query: { status: 'unread', limit: 50 },
    });
    expect(active.items.map((item) => item.id)).toEqual([
      'approval:approval-active',
      'notification:active-note',
    ]);
    expect(active.unread).toBe(2);
    expect(active.notificationUnread).toBe(1);

    const archived = await service.list({
      principal: principalAlice,
      orgId: ORG,
      query: { status: 'unread', limit: 50, archived: 'true' },
    });
    expect(archived.items.map((item) => item.id)).toEqual([
      'approval:approval-archived',
      'notification:archived-note',
    ]);
    expect(archived.items.every((item) => item.archivedAt !== null)).toBe(true);
    expect(archived.unread).toBe(2);
    expect(archived.notificationUnread).toBe(1);

    const archivedHistory = await service.list({
      principal: principalAlice,
      orgId: ORG,
      query: { status: 'history', limit: 50, archived: 'true' },
    });
    expect(archivedHistory.items.map((item) => item.id)).toEqual([
      'approval:approval-archived',
      'notification:archived-note',
    ]);
  });

  test('archiveNotification archives and restores notifications through the actor scope', async () => {
    const { store, service, alice, bob } = await setup();
    const notice = { id: 'org-notice', title: 'Org notice' };
    store.seed(notice);
    store.seed({ id: 'alice-1', title: 'For Alice', recipientActorId: alice });
    store.seed({ id: 'bob-1', title: 'For Bob', recipientActorId: bob });
    const principalAlice = principal('alice', ['desk.read', 'desk.write']);

    await service.archiveNotification(principalAlice, ORG, 'alice-1', true);
    expect(store.rows.find((row) => row.id === 'alice-1')?.archivedAt).toEqual(expect.any(String));
    await service.archiveNotification(principalAlice, ORG, 'org-notice', true);
    expect(store.rows.find((row) => row.id === 'org-notice')?.archivedAt).toEqual(
      expect.any(String),
    );
    await expect(
      service.archiveNotification(principalAlice, ORG, 'bob-1', true),
    ).rejects.toBeInstanceOf(NotificationNotFound);
    await expect(
      service.archiveNotification(principalAlice, ORG, 'missing', true),
    ).rejects.toBeInstanceOf(NotificationNotFound);

    const archived = await service.list({
      principal: principalAlice,
      orgId: ORG,
      query: { status: 'unread', limit: 50, archived: 'true' },
    });
    expect(archived.items.map((item) => item.id).sort()).toEqual(
      ['notification:alice-1', 'notification:org-notice'].sort(),
    );

    await service.archiveNotification(principalAlice, ORG, 'alice-1', false);
    expect(store.rows.find((row) => row.id === 'alice-1')?.archivedAt).toBeNull();
    const active = await service.list({
      principal: principalAlice,
      orgId: ORG,
      query: { status: 'unread', limit: 50 },
    });
    expect(active.items.map((item) => item.id)).toEqual(['notification:alice-1']);
  });

  test('approval archive use case enforces eligibility and updates archivedAt', async () => {
    const { harness, approvals, service, alice, bob } = await setup();
    approvals.seed({
      id: 'approval-alice',
      question: 'Alice approval',
      targetActorId: alice,
      status: 'pending',
    });
    approvals.seed({ id: 'approval-bob', question: 'Bob approval', targetActorId: bob });
    const authority = new ApprovalAuthorityService(
      harness.actors,
      harness.agents,
      harness.departments,
      harness.departmentMembers,
      harness.memberships,
    );
    const setArchive = new SetApprovalArchiveUseCase(approvals, authority);
    const setInboxArchive = new SetInboxApprovalArchiveUseCase(setArchive);
    const principalAlice = principal('alice', ['desk.read', 'desk.write']);

    await setInboxArchive.execute({
      principal: principalAlice,
      orgId: ORG,
      approvalId: 'approval-alice',
      archived: true,
    });
    expect(approvals.rows.find((row) => row.id === 'approval-alice')?.archivedAt).toEqual(
      expect.any(String),
    );
    expect(approvals.rows.find((row) => row.id === 'approval-alice')?.status).toBe('pending');
    await expect(
      setInboxArchive.execute({
        principal: principalAlice,
        orgId: ORG,
        approvalId: 'approval-bob',
        archived: true,
      }),
    ).rejects.toBeInstanceOf(ApprovalForbidden);
    await expect(
      setInboxArchive.execute({
        principal: principal('alice', []),
        orgId: ORG,
        approvalId: 'approval-alice',
        archived: false,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const archived = await service.list({
      principal: principalAlice,
      orgId: ORG,
      query: { status: 'unread', limit: 50, kind: 'approval', archived: 'true' },
    });
    expect(archived.items.map((item) => item.id)).toEqual(['approval:approval-alice']);
    expect(archived.items[0]?.archivedAt).toEqual(expect.any(String));
    expect(archived.unread).toBe(0);

    await setInboxArchive.execute({
      principal: principalAlice,
      orgId: ORG,
      approvalId: 'approval-alice',
      archived: false,
    });
    expect(approvals.rows.find((row) => row.id === 'approval-alice')?.archivedAt).toBeNull();
    const active = await service.list({
      principal: principalAlice,
      orgId: ORG,
      query: { status: 'unread', limit: 50, kind: 'approval' },
    });
    expect(active.items.map((item) => item.id)).toEqual(['approval:approval-alice']);
  });
});
