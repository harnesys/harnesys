import { describe, expect, test } from 'bun:test';
import type { SessionEvent } from 'harnesys';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueCommentInsert, IssueCommentRecord } from '../../domain/issue/issue.ts';
import { IssueCommentRepositoryPort } from '../../domain/issue/issue-comment-repository.port.ts';
import type { IssueDomainEvent } from '../../domain/issue/issue-events.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { NullActorLogger } from '../actors/actor-directory.fixture.ts';
import type { NotificationFanOutInput } from '../notifications/notification.service.ts';
import { MemoryBoards, MemoryIssues } from './create-issue.use-case.fakes.ts';
import { issueRecord, NOW } from './dispatch-issue-execution.fakes.ts';
import { IssueExecutionSettledCoordinator } from './issue-execution-settled.coordinator.ts';
import { IssueRunNoticeUseCase } from './issue-run-notice.use-case.ts';
import type { IssueRunOutcomeKind } from './issue-run-outcome.ts';

const ORG = 'org-1';
const ISSUE = 'issue-1';
const RUN = 'run-1';
const STARTED_AT = '2026-01-01T00:00:00.000Z';
const SETTLED_AT = '2026-01-01T00:10:00.000Z';

type SettledEvent = Extract<IssueDomainEvent, { type: 'issue-execution-settled' }>;

function board(): IssueBoardRecord {
  return {
    id: 'board-1',
    orgId: ORG,
    name: 'Board',
    description: '',
    color: '#000000',
    icon: 'kanban',
    status: 'active',
    departmentId: 'unit-board',
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    statuses: [
      { key: 'doing', label: 'Doing', category: 'started', order: 0, isEntry: true },
      { key: 'done', label: 'Done', category: 'finished', order: 1, isEntry: false },
    ],
    rules: [],
  };
}

function actor(id: string, kind: 'user' | 'agent', refId: string): ActorRecord {
  return {
    id,
    orgId: ORG,
    kind,
    refId,
    displayName: id,
    handle: null,
    avatar: null,
    color: null,
    status: 'active',
    listed: true,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

class MemoryComments extends IssueCommentRepositoryPort {
  readonly rows: IssueCommentRecord[] = [];

  async listByIssue(_orgId: string, issueId: string): Promise<IssueCommentRecord[]> {
    return this.rows.filter((row) => row.issueId === issueId);
  }

  async countsByIssue(): Promise<[]> {
    return [];
  }

  async insert(rec: IssueCommentInsert): Promise<IssueCommentRecord> {
    const row: IssueCommentRecord = { ...rec, author: null };
    this.rows.push(row);
    return row;
  }

  async deleteByIssue(): Promise<void> {}
}

class RecordingIssueEvents extends IssueEventsPort {
  readonly events: IssueDomainEvent[] = [];

  emit(_orgId: string, event: IssueDomainEvent): void {
    this.events.push(event);
  }

  subscribe(): () => void {
    return () => undefined;
  }
}

class RecordingNotifications {
  readonly calls: NotificationFanOutInput[] = [];

  async notify(input: NotificationFanOutInput) {
    this.calls.push(input);
    return {
      delivered: input.recipientActorIds.length,
      duplicates: 0,
      failed: 0,
      truncated: false,
      orgNotice: input.recipientActorIds.length === 0,
    };
  }
}

function settleEvent(
  outcome: IssueRunOutcomeKind,
  extra: { message?: string; code?: string } = {},
): SettledEvent {
  return {
    type: 'issue-execution-settled',
    issueId: ISSUE,
    runId: RUN,
    agentId: 'agent-1',
    outcome,
    startedAt: STARTED_AT,
    settledAt: SETTLED_AT,
    ...extra,
  };
}

interface HarnessOptions {
  outcome: IssueRunOutcomeKind;
  message?: string;
  code?: string;
  statusKey?: string;
  runEvents?: SessionEvent[] | null;
}

function harness(options: HarnessOptions) {
  const issues = new MemoryIssues();
  issues.rows.set(
    ISSUE,
    issueRecord({
      id: ISSUE,
      statusKey: options.statusKey ?? 'doing',
      assigneeActorId: 'actor-user-1',
    }),
  );
  const comments = new MemoryComments();
  const issueEvents = new RecordingIssueEvents();
  const notifications = new RecordingNotifications();
  const runEvents =
    options.runEvents === undefined
      ? [
          { type: 'run.started', attempt: 1, runId: RUN, seq: 1 },
          { type: 'run.completed', runId: RUN, seq: 2 },
        ]
      : options.runEvents;
  const executor = {
    events: async () => {
      if (runEvents === null) {
        throw new Error('run event store unavailable');
      }
      return { listByRun: async () => runEvents };
    },
    lifecycle: async () => ({
      get: async () => ({ runId: RUN, threadId: 'thread-1', parentRunId: undefined }),
      childrenByParent: async () => [],
    }),
  } as never;
  const ruleDirectory = {
    snapshot: async () => ({
      actors: [
        actor('actor-user-1', 'user', 'user-1'),
        actor('actor-user-2', 'user', 'user-2'),
        actor('actor-agent-1', 'agent', 'agent-1'),
      ],
      agents: [{ id: 'agent-1', status: 'active', ownerActorId: 'actor-user-1' }],
      departments: [
        {
          id: 'unit-board',
          orgId: ORG,
          name: 'Board unit',
          kind: 'department',
          description: '',
          parentId: null,
          createdAt: NOW,
          updatedAt: NOW,
        },
      ],
      memberships: [
        {
          orgId: ORG,
          departmentId: 'unit-board',
          actorId: 'actor-user-1',
          role: 'lead',
          isPrimary: true,
          joinedAt: NOW,
        },
      ],
      orgRoleActorIds: { owner: ['actor-user-1'], admin: ['actor-user-2'] },
    }),
  } as never;
  const notice = new IssueRunNoticeUseCase(
    issues,
    new MemoryBoards(board()),
    comments,
    {
      findByRunId: async () => ({
        id: 'execution-1',
        orgId: ORG,
        issueId: ISSUE,
        runId: RUN,
        agentId: 'agent-1',
        worktreeId: null,
        correlationId: `issue:${ISSUE}:doing:agent-1`,
        leaseEpoch: 0,
        state: 'released',
        requestedStatus: 'doing',
        ruleId: null,
        profileId: null,
        createdAt: STARTED_AT,
        updatedAt: SETTLED_AT,
      }),
      findActiveByIssue: async () => null,
    } as never,
    issueEvents,
    executor,
    { resolve: async () => 'actor-agent-1' } as never,
    ruleDirectory,
    notifications as never,
    new NullActorLogger(),
  );
  return {
    issues,
    comments,
    issueEvents,
    notifications,
    notice,
    event: settleEvent(options.outcome, {
      ...(options.message === undefined ? {} : { message: options.message }),
      ...(options.code === undefined ? {} : { code: options.code }),
    }),
  };
}

describe('IssueRunNoticeUseCase', () => {
  test('notices a failed run on a started card with a comment and inbox notifications', async () => {
    const h = harness({ outcome: 'failed', message: 'tests failed', code: 'loop_exceeded' });
    await h.notice.handle(ORG, h.event);
    expect(h.comments.rows).toHaveLength(1);
    expect(h.comments.rows[0]?.body.startsWith(`Host notice: Run ${RUN} failed`)).toBe(true);
    expect(h.notifications.calls.length).toBeGreaterThan(0);
    expect(h.notifications.calls[0]?.kind).toBe('agent');
    expect(h.notifications.calls[0]?.sourceKind).toBe('issue');
    expect(h.notifications.calls[0]?.dedupeKey).toBe(
      `issue-run-outcome:failed:${RUN}:actor-user-1`,
    );
    expect(h.issueEvents.events).toContainEqual(
      expect.objectContaining({ type: 'issue', change: 'comment' }),
    );
    expect((await h.issues.findById(ORG, ISSUE))?.updatedAt).toBe(
      h.comments.rows[0]?.createdAt ?? '',
    );
  });

  test('a duplicate settle event adds no second comment or notification', async () => {
    const h = harness({ outcome: 'failed' });
    await h.notice.handle(ORG, h.event);
    const notifications = h.notifications.calls.length;
    await h.notice.handle(ORG, h.event);
    expect(h.comments.rows).toHaveLength(1);
    expect(h.notifications.calls).toHaveLength(notifications);
  });

  test('a cancelled run leaves a comment but no inbox notification', async () => {
    const h = harness({ outcome: 'cancelled' });
    await h.notice.handle(ORG, h.event);
    expect(h.comments.rows).toHaveLength(1);
    expect(h.comments.rows[0]?.body).toContain('was cancelled');
    expect(h.notifications.calls).toHaveLength(0);
  });

  test('a completed run with an issue tool call is not silent and gets no notice', async () => {
    const h = harness({
      outcome: 'completed',
      runEvents: [
        { type: 'run.started', attempt: 1, runId: RUN, seq: 1 },
        {
          type: 'tool',
          phase: 'completed',
          toolCallId: 'tool-1',
          name: 'issue_comment',
          input: { issueId: ISSUE, body: 'done' },
          runId: RUN,
          seq: 2,
        },
        { type: 'run.completed', runId: RUN, seq: 3 },
      ],
    });
    await h.notice.handle(ORG, h.event);
    expect(h.comments.rows).toHaveLength(0);
    expect(h.notifications.calls).toHaveLength(0);
  });

  test('a silent completed run gets a comment and notification', async () => {
    const h = harness({ outcome: 'completed' });
    await h.notice.handle(ORG, h.event);
    expect(h.comments.rows).toHaveLength(1);
    expect(h.notifications.calls.length).toBeGreaterThan(0);
  });

  test('unreadable run events suppress the silent completion notice', async () => {
    const h = harness({ outcome: 'completed', runEvents: null });
    await h.notice.handle(ORG, h.event);
    expect(h.comments.rows).toHaveLength(0);
    expect(h.notifications.calls).toHaveLength(0);
  });

  test('a run_settled rule moving the card out of started wins over the notice', async () => {
    const h = harness({ outcome: 'completed' });
    const rules = {
      handle: async () => {
        await h.issues.update(ORG, ISSUE, { statusKey: 'done', updatedAt: SETTLED_AT });
      },
    } as never;
    const coordinator = new IssueExecutionSettledCoordinator(
      new RecordingIssueEvents(),
      rules,
      h.notice,
      new NullActorLogger(),
    );
    await coordinator.handle(ORG, h.event);
    expect(h.comments.rows).toHaveLength(0);
    expect(h.notifications.calls).toHaveLength(0);
  });
});
