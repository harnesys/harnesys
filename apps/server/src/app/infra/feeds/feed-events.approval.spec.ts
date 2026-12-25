import { describe, expect, test } from 'bun:test';
import type {
  PublishFeedEntryRequest,
  PublishFeedEntryUseCase,
} from '../../application/feeds/publish-feed-entry.use-case.ts';
import type { ApprovalRecord } from '../../domain/approval/approval.ts';
import { ApprovalFeedEventsPublisher } from './feed-events.approval.ts';

function approval(patch: Partial<ApprovalRecord> = {}): ApprovalRecord {
  return {
    id: 'approval-1',
    runId: 'run-1',
    agentId: 'agent-1',
    threadId: 'thread-1',
    interruptId: 'int-1',
    kind: 'tool',
    question: 'Run the deploy script?',
    options: ['approve', 'deny'],
    context: {
      source: 'permission',
      note: 'Needs production access',
      tool: { name: 'shell' },
    },
    status: 'pending',
    targetActorId: 'actor-owner',
    decidedBy: null,
    decidedByActorId: null,
    decidedAt: null,
    decisionSeq: 0,
    resumeState: 'pending',
    createdAt: '2026-12-03T00:00:00.000Z',
    archivedAt: null,
    ...patch,
  };
}

function recordingPublisher(): {
  requests: PublishFeedEntryRequest[];
  publisher: PublishFeedEntryUseCase;
} {
  const requests: PublishFeedEntryRequest[] = [];
  const publisher: PublishFeedEntryUseCase = {
    execute: async (request: PublishFeedEntryRequest) => {
      requests.push(request);
      return { entryId: 'entry-1', created: true, deliveredFeedIds: [] };
    },
  } as never;
  return { requests, publisher };
}

describe('ApprovalFeedEventsPublisher', () => {
  test('publishes approval requested with stable refs and warning severity', async () => {
    const { requests, publisher } = recordingPublisher();
    const feedPublisher = new ApprovalFeedEventsPublisher(publisher);
    await feedPublisher.handle('org-1', { type: 'requested', approval: approval() });

    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      orgId: 'org-1',
      eventType: 'approval.requested',
      severity: 'warning',
      actorKind: 'agent',
      actorLabel: 'agent-1',
      title: 'Approval requested: Run the deploy script?',
      facets: { agentId: 'agent-1', actorId: null },
      refs: { approvalId: 'approval-1', threadId: 'thread-1' },
      dedupeKey: 'approval:approval-1:requested:0:pending',
      occurredAt: '2026-12-03T00:00:00.000Z',
    });
    expect(requests[0]?.tags).toEqual(['tool', 'pending', 'permission']);
    expect(requests[0]?.blocks?.[0]).toMatchObject({
      type: 'fields',
      fields: expect.arrayContaining([
        { label: 'Tool', value: 'shell' },
        { label: 'Approval', value: 'approval-1' },
      ]),
    });
  });

  test('publishes decided and cancelled approvals with decision-specific severity and actor', async () => {
    const { requests, publisher } = recordingPublisher();
    const feedPublisher = new ApprovalFeedEventsPublisher(publisher);
    await feedPublisher.handle('org-1', {
      type: 'decided',
      approval: approval({
        status: 'denied',
        decidedBy: 'Alice',
        decidedByActorId: 'actor-alice',
        decidedAt: '2026-12-03T00:05:00.000Z',
        decisionSeq: 1,
      }),
    });
    await feedPublisher.handle('org-1', {
      type: 'cancelled',
      approval: approval({ status: 'cancelled', decisionSeq: 2 }),
    });

    expect(requests.map((request) => request.eventType)).toEqual([
      'approval.decided',
      'approval.cancelled',
    ]);
    expect(requests[0]).toMatchObject({
      severity: 'error',
      actorId: 'actor-alice',
      actorLabel: 'Alice',
      title: 'Approval denied: Run the deploy script?',
      occurredAt: '2026-12-03T00:05:00.000Z',
      dedupeKey: 'approval:approval-1:decided:1:denied',
    });
    expect(requests[1]).toMatchObject({
      severity: 'warning',
      actorKind: 'system',
      title: 'Approval cancelled: Run the deploy script?',
      dedupeKey: 'approval:approval-1:cancelled:2:cancelled',
    });
  });
});
