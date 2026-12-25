import { describe, expect, test } from 'bun:test';
import type {
  PublishFeedEntryRequest,
  PublishFeedEntryUseCase,
} from '../../application/feeds/publish-feed-entry.use-case.ts';
import type { ApprovalRecord } from '../../domain/approval/approval.ts';
import type { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import type { EscalationEventRecord } from '../../domain/escalation/escalation.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { EscalationFeedEventsPublisher } from './feed-events.escalation.ts';

function record(patch: Partial<EscalationEventRecord> = {}): EscalationEventRecord {
  return {
    id: 'esc-1',
    orgId: 'org-1',
    policyId: 'policy-1',
    policyName: 'Stalled issue watchdog',
    stepId: 'step-1',
    stepPosition: 1,
    subjectKind: 'issue',
    subjectId: 'issue-1',
    anchorAt: '2026-12-03T00:00:00.000Z',
    state: 'done',
    attempts: 1,
    actionKind: 'notify',
    targetActorId: 'actor-lead',
    detail: 'notified:1:0',
    lastError: null,
    claimedAt: '2026-12-03T01:00:00.000Z',
    finishedAt: '2026-12-03T01:00:01.000Z',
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

function issueStore(issue: IssueRecord | null): IssueRepositoryPort {
  return {
    findById: async () => issue ?? undefined,
  } as never;
}

function approvalStore(approval: ApprovalRecord | null): ApprovalStorePort {
  return {
    get: async () => approval,
  } as never;
}

describe('EscalationFeedEventsPublisher', () => {
  test('publishes an escalation fired for an issue with issue refs and facets', async () => {
    const { requests, publisher } = recordingPublisher();
    const feedPublisher = new EscalationFeedEventsPublisher(
      publisher,
      issueStore({
        id: 'issue-1',
        title: 'Release is blocked',
        boardId: 'board-1',
        sourceId: 'source-1',
        assigneeAgentId: 'agent-1',
      } as IssueRecord),
      approvalStore(null),
    );
    await feedPublisher.handle('org-1', { type: 'finished', event: record() });

    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      orgId: 'org-1',
      eventType: 'escalation.fired',
      severity: 'warning',
      actorKind: 'system',
      title: 'Escalation done: Release is blocked',
      body: 'notified:1:0',
      tags: ['done', 'notify', 'issue'],
      facets: {
        sourceId: 'source-1',
        boardId: 'board-1',
        agentId: 'agent-1',
      },
      refs: { issueId: 'issue-1', boardId: 'board-1' },
      occurredAt: '2026-12-03T01:00:01.000Z',
      dedupeKey: 'escalation:esc-1:done',
    });
  });

  test('publishes failed approval escalations with error severity and approval refs', async () => {
    const { requests, publisher } = recordingPublisher();
    const feedPublisher = new EscalationFeedEventsPublisher(
      publisher,
      issueStore(null),
      approvalStore({
        id: 'approval-1',
        agentId: 'agent-2',
        threadId: 'thread-2',
        question: 'Allow file edit?',
      } as ApprovalRecord),
    );
    await feedPublisher.handle('org-1', {
      type: 'finished',
      event: record({
        state: 'failed',
        subjectKind: 'approval',
        subjectId: 'approval-1',
        actionKind: 'assign',
        lastError: 'notification delivery failed',
      }),
    });

    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      eventType: 'escalation.fired',
      severity: 'error',
      title: 'Escalation failed: Allow file edit?',
      body: 'notification delivery failed',
      tags: ['failed', 'assign', 'approval'],
      facets: { agentId: 'agent-2', boardId: null, sourceId: null },
      refs: { approvalId: 'approval-1', threadId: 'thread-2' },
      dedupeKey: 'escalation:esc-1:failed',
    });
  });
});
