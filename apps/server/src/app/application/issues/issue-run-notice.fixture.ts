import type { RunSettledOutcome } from '@harnesys/contracts';
import type { SessionEvent } from 'harnesys';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import type { BoardRuleRecord, IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueCommentInsert, IssueCommentRecord } from '../../domain/issue/issue.ts';
import { IssueCommentRepositoryPort } from '../../domain/issue/issue-comment-repository.port.ts';
import type { IssueDomainEvent } from '../../domain/issue/issue-events.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { NullActorLogger } from '../actors/actor-directory.fixture.ts';
import type { NotificationFanOutInput } from '../notifications/notification.service.ts';
import { MemoryBoards, MemoryIssues } from './create-issue.use-case.fakes.ts';
import { issueRecord, NOW } from './dispatch-issue-execution.fakes.ts';
import { IssueRunNoticeUseCase } from './issue-run-notice.use-case.ts';
import type { IssueRunOutcomeKind } from './issue-run-outcome.ts';

export const ORG = 'org-1';
export const ISSUE = 'issue-1';
export const RUN = 'run-1';
export const STARTED_AT = '2026-01-01T00:00:00.000Z';
export const SETTLED_AT = '2026-01-01T00:10:00.000Z';
export const MOVED_AT = '2026-01-01T00:11:00.000Z';

export type SettledEvent = Extract<IssueDomainEvent, { type: 'issue-execution-settled' }>;

function board(rules: BoardRuleRecord[]): IssueBoardRecord {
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
      { key: 'review', label: 'Review', category: 'started', order: 1, isEntry: false },
      { key: 'done', label: 'Done', category: 'finished', order: 2, isEntry: false },
    ],
    rules,
  };
}

export function settleRule(input: {
  id?: string;
  statusKey?: string;
  outcomes: RunSettledOutcome[];
  verdicts?: string[];
  targetStatusKey?: string;
}): BoardRuleRecord {
  return {
    id: input.id ?? 'rule-settle',
    trigger: {
      type: 'run_settled',
      outcomes: input.outcomes,
      ...(input.statusKey === undefined ? {} : { statusKey: input.statusKey }),
      ...(input.verdicts === undefined ? {} : { verdicts: input.verdicts }),
    },
    conditions: [],
    guards: [],
    actions: [{ type: 'set_status', statusKey: input.targetStatusKey ?? 'done' }],
    position: 0,
    enabled: true,
    createdByUserId: null,
    createdByActorId: null,
    createdAt: NOW,
  };
}

export function retryRule(input: {
  id?: string;
  statusKey?: string;
  outcomes: RunSettledOutcome[];
}): BoardRuleRecord {
  return {
    id: input.id ?? 'rule-retry',
    trigger: {
      type: 'run_settled',
      outcomes: input.outcomes,
      ...(input.statusKey === undefined ? {} : { statusKey: input.statusKey }),
    },
    conditions: [],
    guards: [],
    actions: [{ type: 'assign', target: { kind: 'actor', actorId: 'actor-agent-1' } }],
    position: 0,
    enabled: true,
    createdByUserId: null,
    createdByActorId: null,
    createdAt: NOW,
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

export class RecordingIssueEvents extends IssueEventsPort {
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
      notificationIds: input.recipientActorIds.map(() => crypto.randomUUID()),
    };
  }
}

export function settleEvent(
  outcome: IssueRunOutcomeKind,
  extra: { message?: string; code?: string; verdict?: string | null } = {},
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

export interface HarnessOptions {
  outcome: IssueRunOutcomeKind;
  message?: string;
  code?: string;
  verdict?: string | null;
  rules?: BoardRuleRecord[];
  statusKey?: string;
  statusEnteredAt?: string | null;
  runEvents?: SessionEvent[] | null;
  assigneeAgentId?: string | null;
  assigneeActorId?: string | null;
  activeRun?: boolean;
}

export function harness(options: HarnessOptions) {
  const issues = new MemoryIssues();
  issues.rows.set(
    ISSUE,
    issueRecord({
      id: ISSUE,
      statusKey: options.statusKey ?? 'doing',
      statusEnteredAt: options.statusEnteredAt === undefined ? STARTED_AT : options.statusEnteredAt,
      assigneeAgentId: options.assigneeAgentId ?? null,
      assigneeActorId:
        options.assigneeActorId === undefined ? 'actor-user-1' : options.assigneeActorId,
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
    new MemoryBoards(board(options.rules ?? [])),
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
      findActiveByIssue: async () =>
        options.activeRun === true
          ? {
              id: 'execution-active',
              orgId: ORG,
              issueId: ISSUE,
              runId: 'run-active',
              agentId: 'agent-1',
              worktreeId: null,
              correlationId: `issue:${ISSUE}:review:agent-1`,
              leaseEpoch: 0,
              state: 'active',
              requestedStatus: 'review',
              ruleId: null,
              profileId: null,
              createdAt: STARTED_AT,
              updatedAt: SETTLED_AT,
            }
          : null,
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
      ...(options.verdict === undefined ? {} : { verdict: options.verdict }),
    }),
  };
}
