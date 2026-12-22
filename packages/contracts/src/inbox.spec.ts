import { describe, expect, test } from 'bun:test';
import { ApprovalPublicSchema, ListApprovalsQuerySchema } from './approvals.ts';
import { InboxItemSchema, InboxListQuerySchema } from './inbox.ts';
import { NotificationRecordSchema } from './notifications.ts';

describe('inbox archive contracts', () => {
  test('InboxListQuerySchema accepts an optional archived flag', () => {
    expect(InboxListQuerySchema.parse({ status: 'unread', limit: 50 }).archived).toBeUndefined();
    expect(InboxListQuerySchema.parse({ archived: 'true' }).archived).toBe('true');
    expect(InboxListQuerySchema.parse({ archived: 'false' }).archived).toBe('false');
  });

  test('InboxItemSchema defaults archivedAt to null', () => {
    const item = InboxItemSchema.parse({
      id: 'notification:1',
      kind: 'system',
      title: 'Notice',
      text: '',
      createdAt: '2026-12-03T00:00:00.000Z',
    });
    expect(item.archivedAt).toBeNull();
  });

  test('NotificationRecordSchema defaults archivedAt to null', () => {
    const record = NotificationRecordSchema.parse({
      id: '11111111-1111-4111-8111-111111111111',
      orgId: 'org-1',
      channel: 'inbox',
      title: 'Notice',
      text: '',
      createdAt: '2026-12-03T00:00:00.000Z',
    });
    expect(record.archivedAt).toBeNull();
  });

  test('ApprovalPublicSchema defaults archivedAt to null and query accepts includeArchived', () => {
    const approval = ApprovalPublicSchema.parse({
      id: '11111111-1111-4111-8111-111111111111',
      runId: '22222222-2222-4222-8222-222222222222',
      agentId: '33333333-3333-4333-8333-333333333333',
      threadId: null,
      interruptId: 'int-1',
      kind: 'tool',
      question: 'allow?',
      options: ['approve', 'deny'],
      context: { source: 'permission' },
      status: 'pending',
      decidedBy: null,
      decidedAt: null,
      decisionSeq: 0,
      createdAt: '2026-12-03T00:00:00.000Z',
    });
    expect(approval.archivedAt).toBeNull();
    expect(ListApprovalsQuerySchema.parse({}).includeArchived).toBeUndefined();
    expect(ListApprovalsQuerySchema.parse({ includeArchived: 'true' }).includeArchived).toBe(
      'true',
    );
  });
});
