import { describe, expect, test } from 'bun:test';
import type { InboxItem } from '@harnesys/contracts';
import type { ThreadKind } from '@harnesys/studio-shared';
import type { Thread } from '@/entities/thread';
import {
  buildInboxEntries,
  INBOX_EVENT_SECTION_LABELS,
  inboxItemArchiveTarget,
  inboxRowActions,
  inboxThreadSectionCounts,
  isInboxItemArchived,
} from './inbox-events';

function thread(kind: ThreadKind, id: string): Thread {
  return {
    id,
    title: 'Thread',
    kind,
    agentId: null,
    members: [],
    updatedAt: '2026-01-01T00:00:00.000Z',
    unread: false,
    workspaceRef: null,
  };
}

function workflowItem(): InboxItem {
  return {
    id: 'notification:1',
    kind: 'workflow',
    title: 'Workflow needs input',
    text: 'Approve the step',
    fields: [{ label: 'Workflow', value: '11111111-1111-4111-8111-111111111111' }],
    sourceKind: 'workflow_run',
    sourceId: 'run-1',
    actorId: null,
    readAt: null,
    deliveredAt: null,
    createdAt: '2026-01-01T00:00:01.000Z',
    archivedAt: null,
    readOnly: false,
  };
}

describe('workflow inbox entries', () => {
  test('has a workflow section label and keeps workflow items in their own group', () => {
    expect(INBOX_EVENT_SECTION_LABELS.workflow).toBe('Workflows');
    const entries = buildInboxEntries({
      items: [workflowItem()],
      waitingThreads: [],
      errorThreads: [],
      status: 'unread',
    });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ section: 'workflow', item: { kind: 'workflow' } });
  });

  test('hides waiting/error workflow threads from inbox entries', () => {
    const entries = buildInboxEntries({
      items: [],
      waitingThreads: [thread('workflow', 'wf-1')],
      errorThreads: [thread('workflow', 'wf-2'), thread('chat', 'chat-1')],
      status: 'unread',
    });
    expect(entries.map((entry) => entry.key)).toEqual(['error:chat-1']);
  });

  test('counts waiting and error sections like inbox entries', () => {
    expect(
      inboxThreadSectionCounts(
        [thread('chat', 'waiting-1'), thread('chat', 'error-1'), thread('workflow', 'wf-1')],
        [thread('chat', 'error-1'), thread('workflow', 'wf-2')],
      ),
    ).toEqual({ error: 1, waiting: 1 });
  });
});

describe('inbox archive helpers', () => {
  test('dispatches notifications and approvals to their own endpoint ids', () => {
    expect(
      inboxItemArchiveTarget({
        id: 'notification:note-1',
        kind: 'mention',
        sourceKind: 'thread',
        sourceId: 'thread-1',
      }),
    ).toEqual({ kind: 'notification', id: 'note-1' });
    expect(
      inboxItemArchiveTarget({
        id: 'approval:approval-1',
        kind: 'approval',
        sourceKind: 'approval',
        sourceId: 'approval-1',
      }),
    ).toEqual({ kind: 'approval', id: 'approval-1' });
    expect(
      inboxItemArchiveTarget({
        id: 'approval:approval-2',
        kind: 'system',
        sourceKind: 'approval',
        sourceId: null,
      }),
    ).toEqual({ kind: 'approval', id: 'approval-2' });
  });

  test('reads the archived timestamp from inbox items', () => {
    expect(isInboxItemArchived({ ...workflowItem(), archivedAt: null })).toBe(false);
    expect(isInboxItemArchived({ ...workflowItem(), archivedAt: '2026-01-02T00:00:00.000Z' })).toBe(
      true,
    );
  });

  test('shows delete only on archived deletable items and hides mark-read in archived view', () => {
    expect(inboxRowActions({ kind: 'mention', archived: false, unread: true })).toEqual({
      archive: true,
      markRead: true,
      delete: false,
    });
    expect(inboxRowActions({ kind: 'mention', archived: true, unread: true })).toEqual({
      archive: true,
      markRead: false,
      delete: true,
    });
    expect(inboxRowActions({ kind: 'approval', archived: true, unread: false })).toEqual({
      archive: true,
      markRead: false,
      delete: false,
    });
    expect(inboxRowActions({ kind: 'approval', archived: false, unread: false })).toEqual({
      archive: true,
      markRead: false,
      delete: false,
    });
  });
});
