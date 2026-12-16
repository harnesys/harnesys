import { Injectable, Logger } from '@harnesys/brix';
import type { RuleNotificationTarget } from '@harnesys/contracts';
import type { RunEventStore, RunLifecycleStore, SessionEvent } from 'harnesys';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import type {
  IssueCommentInsert,
  IssueCommentRecord,
  IssueRecord,
} from '../../domain/issue/issue.ts';
import { IssueCommentRepositoryPort } from '../../domain/issue/issue-comment-repository.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { resolveRuleNotifyTargets } from '../../domain/issue/rule-targets.ts';
import { settleCoverage } from '../../domain/issue/settle-coverage.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { CollaborationActorResolver } from '../actors/collaboration-actor.resolver.ts';
import { NotificationService } from '../notifications/notification.service.ts';
import {
  assigneeActorIdOf,
  collectDescendants,
  type IssueExecutionSettledEvent,
  movedAfterSettle,
  outcomeOf,
  type SettleNoticeContent,
  settleNoticeContent,
  settleNoticeKind,
} from './issue-run-notice-helpers.ts';
import {
  hostNoticeBody,
  isHostNoticeFor,
  movedCardWithoutExecutorText,
  movedCardWithoutRunText,
} from './issue-run-notice-text.ts';
import { hasIssueHandoff } from './issue-run-silence.ts';
import { RuleDirectoryService } from './rule-directory.service.ts';

interface RunNoticeInput {
  orgId: string;
  issue: IssueRecord;
  board: IssueBoardRecord;
  event: IssueExecutionSettledEvent;
  text: string;
  title: string;
}

interface NoticeContext {
  issue: IssueRecord;
  board: IssueBoardRecord;
  comments: IssueCommentRecord[];
  execution: IssueExecution | null;
}

const COMMENT_EVENT_TEXT_LIMIT = 500;

@Injectable()
export class IssueRunNoticeUseCase {
  private readonly log: Logger;
  private readonly inFlight = new Set<string>();

  constructor(
    private readonly issues: IssueRepositoryPort,
    private readonly boards: IssueBoardRepositoryPort,
    private readonly comments: IssueCommentRepositoryPort,
    private readonly executions: IssueExecutionPort,
    private readonly events: IssueEventsPort,
    private readonly executor: LocalExecutorPort,
    private readonly actingActors: CollaborationActorResolver,
    private readonly ruleDirectory: RuleDirectoryService,
    private readonly notifications: NotificationService,
    logger: Logger,
  ) {
    this.log = logger.child('issue-run-notice');
  }

  async handle(orgId: string, event: IssueExecutionSettledEvent): Promise<void> {
    const key = `${orgId}:${event.runId}`;
    if (this.inFlight.has(key)) {
      return;
    }
    this.inFlight.add(key);
    try {
      await this.handleInner(orgId, event);
    } finally {
      this.inFlight.delete(key);
    }
  }

  private async handleInner(orgId: string, event: IssueExecutionSettledEvent): Promise<void> {
    const context = await this.loadNoticeContext(orgId, event);
    if (context === null) {
      return;
    }
    const { issue, board, comments, execution } = context;
    if (execution !== null && execution.requestedStatus !== issue.statusKey) {
      if (!movedAfterSettle(issue, event)) {
        return;
      }
      await this.noticeMovedCard(orgId, issue, board, event, comments);
      return;
    }
    const coverage = settleCoverage({
      board,
      issue,
      outcome: event.outcome,
      verdict: event.verdict ?? null,
    });
    const kind = settleNoticeKind(board, event, coverage);
    if (kind === 'none' || kind === 'in-place') {
      return;
    }
    const content = settleNoticeContent(issue, event, coverage, kind);
    if (kind === 'uncovered' || kind === 'dead-ref') {
      await this.noticeOutcome({ orgId, issue, board, event, comments, content });
      return;
    }
    if (
      event.outcome === 'completed' &&
      !(await this.isSilentCompletion(orgId, issue, event, comments, execution))
    ) {
      return;
    }
    await this.noticeOutcome({ orgId, issue, board, event, comments, content });
  }

  private async loadNoticeContext(
    orgId: string,
    event: IssueExecutionSettledEvent,
  ): Promise<NoticeContext | null> {
    if (event.fromCancellation === true) {
      return null;
    }
    const issue = await this.issues.findById(orgId, event.issueId);
    if (!issue || issue.archivedAt !== null) {
      return null;
    }
    const board = await this.boards.findById(orgId, issue.boardId);
    if (!board) {
      return null;
    }
    const category = board.statuses.find((status) => status.key === issue.statusKey)?.category;
    if (category !== 'started') {
      return null;
    }
    const comments = await this.comments.listByIssue(orgId, issue.id);
    const execution = await this.executions.findByRunId(orgId, event.runId);
    return { issue, board, comments, execution };
  }

  private async noticeOutcome(input: {
    orgId: string;
    issue: IssueRecord;
    board: IssueBoardRecord;
    event: IssueExecutionSettledEvent;
    comments: readonly { body: string }[];
    content: SettleNoticeContent;
  }): Promise<void> {
    const { orgId, issue, board, event, comments, content } = input;
    if (comments.some((comment) => isHostNoticeFor(comment.body, event.runId))) {
      return;
    }
    await this.postNotice({ orgId, issue, board, event, ...content });
  }

  private async noticeMovedCard(
    orgId: string,
    issue: IssueRecord,
    board: IssueBoardRecord,
    event: IssueExecutionSettledEvent,
    comments: readonly { body: string }[],
  ): Promise<void> {
    if (comments.some((comment) => isHostNoticeFor(comment.body, event.runId))) {
      return;
    }
    const outcome = outcomeOf(event);
    let text: string;
    let title: string;
    if (issue.assigneeAgentId === null) {
      if (issue.assigneeActorId !== null) {
        return;
      }
      text = movedCardWithoutExecutorText(outcome, issue.statusKey);
      title = `Card moved without an executor: ${issue.title}`;
    } else {
      if ((await this.executions.findActiveByIssue(orgId, issue.id)) !== null) {
        return;
      }
      text = movedCardWithoutRunText(outcome, issue.statusKey);
      title = `Card moved without a run: ${issue.title}`;
    }
    await this.postNotice({ orgId, issue, board, event, text, title });
  }

  private async postNotice(input: RunNoticeInput): Promise<void> {
    const { orgId, issue, event, text } = input;
    const now = new Date().toISOString();
    const authorActorId = await this.actingActors.resolve({
      orgId,
      agentId: event.agentId,
    });
    const record: IssueCommentInsert = {
      id: crypto.randomUUID(),
      orgId,
      issueId: issue.id,
      authorType: 'agent',
      authorAgentId: event.agentId,
      authorActorId,
      body: hostNoticeBody(event.runId, text),
      createdAt: now,
    };
    const comment = await this.comments.insert(record);
    const updated = await this.issues.update(orgId, issue.id, { updatedAt: now });
    this.events.emit(orgId, {
      type: 'issue',
      issue: updated,
      change: 'comment',
      comment: {
        id: comment.id,
        text: comment.body.slice(0, COMMENT_EVENT_TEXT_LIMIT),
        ...(comment.authorAgentId === null ? {} : { authorAgentId: comment.authorAgentId }),
      },
    });
    if (event.outcome !== 'cancelled') {
      await this.notify(input);
    }
  }

  private async isSilentCompletion(
    orgId: string,
    issue: IssueRecord,
    event: IssueExecutionSettledEvent,
    comments: readonly { createdAt: string }[],
    execution: IssueExecution | null,
  ): Promise<boolean> {
    if (execution === null || execution.requestedStatus !== issue.statusKey) {
      return false;
    }
    if ((await this.executions.findActiveByIssue(orgId, issue.id)) !== null) {
      return false;
    }
    if (comments.some((comment) => comment.createdAt > event.startedAt)) {
      return false;
    }
    const runEvents = await this.runEventsFor(orgId, event.runId);
    if (runEvents === null) {
      return false;
    }
    return !hasIssueHandoff(runEvents, issue.id, event.startedAt);
  }

  private async runEventsFor(orgId: string, runId: string): Promise<SessionEvent[] | null> {
    let events: RunEventStore;
    let lifecycle: RunLifecycleStore;
    try {
      [events, lifecycle] = await Promise.all([
        this.executor.events(orgId),
        this.executor.lifecycle(orgId),
      ]);
    } catch {
      return null;
    }
    try {
      const record = await lifecycle.get(runId);
      if (record === null) {
        return null;
      }
      const runIds = new Set<string>([runId]);
      if (record.parentRunId !== undefined) {
        runIds.add(record.parentRunId);
      }
      await collectDescendants(lifecycle, runId, runIds);
      const collected: SessionEvent[] = [];
      for (const id of runIds) {
        const list = await events.listByRun(id);
        if (id === runId && list.length === 0) {
          return null;
        }
        collected.push(...list);
      }
      return collected;
    } catch {
      return null;
    }
  }

  private async notify(notice: RunNoticeInput): Promise<void> {
    const { orgId, issue, board, event, text, title } = notice;
    const snapshot = await this.ruleDirectory.snapshot(orgId);
    const targets: RuleNotificationTarget[] = [{ targetKind: 'assignee' }];
    if (board.departmentId !== null && board.departmentId !== undefined) {
      targets.push({ targetKind: 'department-lead', departmentId: board.departmentId });
    }
    targets.push(
      { targetKind: 'assignee-department-lead' },
      { targetKind: 'org-role', role: 'owner' },
      { targetKind: 'org-role', role: 'admin' },
    );
    const context = {
      assigneeActorId: issue.assigneeActorId ?? assigneeActorIdOf(snapshot, issue.assigneeAgentId),
      authorActorId: null,
    };
    const recipientActorIds: string[] = [];
    for (const target of targets) {
      const resolution = resolveRuleNotifyTargets({ snapshot, target, context });
      for (const actor of resolution.actors) {
        if (
          actor.kind === 'user' &&
          actor.status === 'active' &&
          !recipientActorIds.includes(actor.id)
        ) {
          recipientActorIds.push(actor.id);
        }
      }
    }
    const input = {
      orgId,
      kind: 'agent' as const,
      sourceKind: 'issue' as const,
      sourceId: issue.id,
      title,
      text,
      fields: [
        { label: 'Issue', value: issue.title },
        { label: 'Board', value: board.name },
        { label: 'Status', value: issue.statusKey },
        { label: 'Run', value: event.runId },
      ],
    };
    if (recipientActorIds.length === 0) {
      this.log.warn(
        { orgId, issueId: issue.id, runId: event.runId, outcome: event.outcome },
        'issue run outcome has no active recipients; posting an org notice',
      );
      await this.notifications.notify({ ...input, kind: 'system', recipientActorIds: [] });
      return;
    }
    for (const actorId of recipientActorIds) {
      await this.notifications.notify({
        ...input,
        recipientActorIds: [actorId],
        dedupeKey: `issue-run-outcome:${event.outcome}:${event.runId}:${actorId}`,
      });
    }
  }
}
