import { describe, expect, test } from 'bun:test';
import type { InboxItem } from '@harnesys/contracts';
import type { ThreadKind } from '@harnesys/studio-shared';
import type { Thread } from '@/entities/thread';
import { buildInboxEntries, INBOX_EVENT_SECTION_LABELS } from './inbox-events';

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
});
