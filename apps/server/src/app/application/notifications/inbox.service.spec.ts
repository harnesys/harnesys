import { describe, expect, test } from 'bun:test';
import { InboxItemNotFound } from '../../domain/notifications/notification.error.ts';
import { decodeCreatedAtCursor } from '../cursor.ts';
import { ORG, principal, setup } from './inbox.service.fixture.ts';

describe('InboxService', () => {
  test('lists own notifications plus eligible approvals and hides other targets', async () => {
    const { store, approvals, service, alice, bob } = await setup();
    store.seed({ id: 'org-notice', title: 'Org notice', createdAt: '2026-12-03T00:00:01.000Z' });
    store.seed({
      id: 'alice-1',
      title: 'For Alice',
      recipientActorId: alice,
      kind: 'assignment',
      createdAt: '2026-12-03T00:00:02.000Z',
    });
    store.seed({
      id: 'bob-1',
      title: 'For Bob',
      recipientActorId: bob,
      kind: 'assignment',
      createdAt: '2026-12-03T00:00:03.000Z',
    });
    approvals.seed({
      id: 'approval-alice',
      question: 'Alice approval',
      targetActorId: alice,
      createdAt: '2026-12-03T00:00:04.000Z',
    });
    approvals.seed({
      id: 'approval-bob',
      question: 'Bob approval',
      targetActorId: bob,
      createdAt: '2026-12-03T00:00:05.000Z',
    });
    const page = await service.list({
      principal: principal('alice', ['desk.read', 'desk.write']),
      orgId: ORG,
      query: { status: 'unread', limit: 50 },
    });
    expect(page.items.map((item) => item.id)).toEqual([
      'approval:approval-alice',
      'notification:alice-1',
      'notification:org-notice',
    ]);
    expect(page.items.some((item) => item.id === 'notification:bob-1')).toBe(false);
    expect(page.items.some((item) => item.id === 'approval:approval-bob')).toBe(false);
    const notice = page.items.find((item) => item.id === 'notification:org-notice');
    expect(notice?.readOnly).toBe(true);
    expect(page.unread).toBe(2);
    expect(page.notificationUnread).toBe(1);
  });
  test('org.update sees every approval; history lists decided approvals', async () => {
    const { approvals, service, alice, bob } = await setup();
    approvals.seed({ id: 'approval-alice', question: 'Alice approval', targetActorId: alice });
    approvals.seed({
      id: 'approval-done',
      question: 'Decided approval',
      targetActorId: bob,
      status: 'approved',
      decidedBy: 'web',
      decidedByActorId: bob,
    });
    const page = await service.list({
      principal: principal('carol', ['desk.read', 'org.update']),
      orgId: ORG,
      query: { status: 'history', limit: 50, kind: 'approval' },
    });
    expect(page.items.map((item) => item.id)).toEqual(['approval:approval-done']);
    const unread = await service.list({
      principal: principal('carol', ['desk.read', 'org.update']),
      orgId: ORG,
      query: { status: 'unread', limit: 50, kind: 'approval' },
    });
    expect(unread.items.map((item) => item.id)).toEqual(['approval:approval-alice']);
    expect(unread.unread).toBe(1);
    expect(unread.notificationUnread).toBe(0);
  });
  test('notificationUnread is the full notifications-only unread total regardless of kind/status filters', async () => {
    const { store, approvals, service, alice } = await setup();
    store.seed({
      id: 'alice-assignment',
      title: 'Assigned',
      recipientActorId: alice,
      kind: 'assignment',
      createdAt: '2026-12-03T00:00:01.000Z',
    });
    store.seed({
      id: 'alice-mention',
      title: 'Mentioned',
      recipientActorId: alice,
      kind: 'mention',
      createdAt: '2026-12-03T00:00:02.000Z',
    });
    store.seed({
      id: 'alice-read',
      title: 'Already read',
      recipientActorId: alice,
      kind: 'assignment',
      readAt: '2026-12-03T00:30:00.000Z',
      createdAt: '2026-12-03T00:00:03.000Z',
    });
    approvals.seed({
      id: 'approval-alice',
      question: 'Alice approval',
      targetActorId: alice,
      createdAt: '2026-12-03T00:00:04.000Z',
    });
    const principalAlice = principal('alice', ['desk.read', 'desk.write']);
    const approvalsOnly = await service.list({
      principal: principalAlice,
      orgId: ORG,
      query: { status: 'unread', limit: 50, kind: 'approval' },
    });
    expect(approvalsOnly.notificationUnread).toBe(2);
    expect(approvalsOnly.unread).toBe(1);
    const filtered = await service.list({
      principal: principalAlice,
      orgId: ORG,
      query: { status: 'unread', limit: 50, kind: 'assignment' },
    });
    expect(filtered.notificationUnread).toBe(2);
    expect(filtered.unread).toBe(1);
    const history = await service.list({
      principal: principalAlice,
      orgId: ORG,
      query: { status: 'history', limit: 50 },
    });
    expect(history.notificationUnread).toBe(2);
  });
  test('an eligible approval behind a full page of ineligible rows is visible first', async () => {
    const { approvals, service, alice, bob } = await setup();
    for (let index = 0; index < 60; index += 1) {
      approvals.seed({
        id: `approval-blocked-${String(index).padStart(2, '0')}`,
        question: `Blocked ${index}`,
        targetActorId: bob,
        createdAt: '2026-12-03T00:00:01.000Z',
      });
    }
    approvals.seed({
      id: 'approval-alice',
      question: 'Alice approval',
      targetActorId: alice,
      createdAt: '2026-12-02T23:59:59.000Z',
    });
    const page = await service.list({
      principal: principal('alice', ['desk.read', 'desk.write']),
      orgId: ORG,
      query: { status: 'unread', kind: 'approval', limit: 50 },
    });
    expect(page.items.map((item) => item.id)).toEqual(['approval:approval-alice']);
    expect(page.unread).toBe(1);
  });
  test('org.update sees every approval and the cursor continues across the page', async () => {
    const { approvals, service, alice, bob } = await setup();
    for (let index = 0; index < 60; index += 1) {
      approvals.seed({
        id: `approval-blocked-${String(index).padStart(2, '0')}`,
        question: `Blocked ${index}`,
        targetActorId: bob,
        createdAt: '2026-12-03T00:00:01.000Z',
      });
    }
    approvals.seed({
      id: 'approval-alice',
      question: 'Alice approval',
      targetActorId: alice,
      createdAt: '2026-12-02T23:59:59.000Z',
    });
    const principalCarol = principal('carol', ['desk.read', 'org.update']);
    const first = await service.list({
      principal: principalCarol,
      orgId: ORG,
      query: { status: 'unread', kind: 'approval', limit: 50 },
    });
    expect(first.items).toHaveLength(50);
    expect(first.items.some((item) => item.id === 'approval:approval-alice')).toBe(false);
    if (first.nextCursor === null) {
      throw new Error('expected a next cursor');
    }
    const second = await service.list({
      principal: principalCarol,
      orgId: ORG,
      query: { status: 'unread', kind: 'approval', limit: 50 },
      cursor: decodeCreatedAtCursor(first.nextCursor, 'inbox'),
    });
    expect(second.items).toHaveLength(11);
    expect(second.items.some((item) => item.id === 'approval:approval-alice')).toBe(true);
    expect(second.nextCursor).toBeNull();
  });
  test('mark read applies to own notifications only and refuses approvals', async () => {
    const { store, approvals, service, alice, bob } = await setup();
    store.seed({ id: 'org-notice', title: 'Org notice' });
    store.seed({ id: 'alice-1', title: 'For Alice', recipientActorId: alice });
    store.seed({ id: 'bob-1', title: 'For Bob', recipientActorId: bob });
    approvals.seed({ id: 'approval-alice', question: 'Alice approval', targetActorId: alice });
    await service.markRead(principal('alice', ['desk.read']), ORG, 'alice-1');
    expect(store.rows.find((row) => row.id === 'alice-1')?.readAt).not.toBeNull();
    await expect(
      service.markRead(principal('alice', ['desk.read']), ORG, 'bob-1'),
    ).rejects.toBeInstanceOf(InboxItemNotFound);
    await expect(
      service.markRead(principal('alice', ['desk.read']), ORG, 'org-notice'),
    ).rejects.toBeInstanceOf(InboxItemNotFound);
    await expect(
      service.markRead(principal('alice', ['desk.read']), ORG, 'approval:approval-alice'),
    ).rejects.toBeInstanceOf(InboxItemNotFound);
  });
  test('read-all clears only the actor personal rows', async () => {
    const { store, service, alice, bob } = await setup();
    store.seed({ id: 'org-notice', title: 'Org notice' });
    store.seed({ id: 'alice-1', title: 'For Alice', recipientActorId: alice });
    store.seed({ id: 'alice-2', title: 'For Alice 2', recipientActorId: alice });
    store.seed({ id: 'bob-1', title: 'For Bob', recipientActorId: bob });
    await expect(service.markAllRead(principal('alice', ['desk.read']), ORG)).resolves.toBe(2);
    expect(store.rows.find((row) => row.id === 'bob-1')?.readAt).toBeNull();
    expect(store.rows.find((row) => row.id === 'org-notice')?.readAt).toBeNull();
  });

  test('a node principal cannot read the inbox', async () => {
    const { service } = await setup();
    await expect(
      service.list({
        principal: { kind: 'node', nodeId: 'node-1', orgId: ORG },
        orgId: ORG,
        query: { status: 'unread', limit: 50 },
      }),
    ).rejects.toThrow(/user session/);
  });

  test('derives a memory_promotion inbox item per agent with pending promotions', async () => {
    const { harness, promotions, service } = await setup();
    harness.agents.items.push({
      id: 'agent-memo',
      orgId: ORG,
      name: 'Memo Probe',
    } as (typeof harness.agents.items)[number]);
    promotions.summaries.push({
      agentName: 'Memo Probe',
      count: 3,
      latestCreatedAt: '2026-12-03T00:00:07.000Z',
    });
    const unread = await service.list({
      principal: principal('alice', ['desk.read', 'desk.write']),
      orgId: ORG,
      query: { status: 'unread', limit: 50, kind: 'memory_promotion' },
    });
    expect(unread.items).toHaveLength(1);
    expect(unread.items[0]).toMatchObject({
      id: 'memory_promotion:agent-memo',
      kind: 'memory_promotion',
      sourceKind: 'agent',
      sourceId: 'agent-memo',
      title: 'Memo Probe has 3 memory notes to promote',
      createdAt: '2026-12-03T00:00:07.000Z',
    });
    expect(unread.unread).toBe(1);
    expect(unread.notificationUnread).toBe(0);
    const history = await service.list({
      principal: principal('alice', ['desk.read', 'desk.write']),
      orgId: ORG,
      query: { status: 'history', limit: 50, kind: 'memory_promotion' },
    });
    expect(history.items).toEqual([]);
  });

  test('derives a skill_update inbox item per pending skill proposal', async () => {
    const { skillProposals, service } = await setup();
    skillProposals.rows.push({
      id: 'proposal-1',
      skillName: 'post-writer',
      baseVersion: 2,
      rationale: 'Sharper call to action',
      author: 'agent:agent-1',
      authorKind: 'agent',
      threadId: 'thread-1',
      createdAt: '2026-12-03T00:00:08.000Z',
      base: { description: 'Writes posts', instructions: 'Old body.', files: [] },
      proposed: { instructions: 'New body.' },
      status: 'pending',
      decidedAt: null,
      decidedBy: null,
      decidedNote: null,
      appliedVersion: null,
    });
    const page = await service.list({
      principal: principal('alice', ['desk.read', 'desk.write']),
      orgId: ORG,
      query: { status: 'unread', limit: 50, kind: 'skill_update' },
    });
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({
      id: 'skill_update:proposal-1',
      kind: 'skill_update',
      sourceKind: 'skill_proposal',
      sourceId: 'proposal-1',
      title: 'Update skill "post-writer"',
      createdAt: '2026-12-03T00:00:08.000Z',
    });
    expect(page.unread).toBe(1);
    expect(page.notificationUnread).toBe(0);
    const history = await service.list({
      principal: principal('alice', ['desk.read', 'desk.write']),
      orgId: ORG,
      query: { status: 'history', limit: 50, kind: 'skill_update' },
    });
    expect(history.items).toEqual([]);
  });

  test('hides raw skill_update notification rows and keeps derived proposal items', async () => {
    const { store, skillProposals, service, alice } = await setup();
    store.seed({
      id: 'skill-notice',
      title: 'Skill update waiting in Inbox: post-writer',
      kind: 'skill_update',
      sourceKind: 'skill_proposal',
      sourceId: 'proposal-1',
      recipientActorId: alice,
      createdAt: '2026-12-03T00:00:09.000Z',
    });
    skillProposals.rows.push({
      id: 'proposal-1',
      skillName: 'post-writer',
      baseVersion: 1,
      rationale: 'Sharper instructions',
      author: 'agent:agent-1',
      authorKind: 'agent',
      threadId: 'thread-1',
      createdAt: '2026-12-03T00:00:09.000Z',
      base: { description: 'Writes posts', instructions: 'Old.', files: [] },
      proposed: { instructions: 'New.' },
      status: 'pending',
      decidedAt: null,
      decidedBy: null,
      decidedNote: null,
      appliedVersion: null,
    });
    const page = await service.list({
      principal: principal('alice', ['desk.read', 'desk.write']),
      orgId: ORG,
      query: { status: 'unread', limit: 50 },
    });
    expect(page.items.map((item) => item.id)).toEqual(['skill_update:proposal-1']);
    expect(page.unread).toBe(1);
    expect(page.notificationUnread).toBe(0);
  });
});
