import { Injectable, Logger } from '@harnesys/brix';
import type { RuleNotificationTarget } from '@harnesys/contracts';
import type { RunEventStore, RunLifecycleStore, SessionEvent } from 'harnesys';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import type { IssueCommentInsert, IssueRecord } from '../../domain/issue/issue.ts';
import { IssueCommentRepositoryPort } from '../../domain/issue/issue-comment-repository.port.ts';
import type { IssueDomainEvent } from '../../domain/issue/issue-events.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import type { RuleDirectorySnapshot } from '../../domain/issue/rule-targets.ts';
import { resolveRuleNotifyTargets } from '../../domain/issue/rule-targets.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { CollaborationActorResolver } from '../actors/collaboration-actor.resolver.ts';
import { NotificationService } from '../notifications/notification.service.ts';
import { hostNoticeBody, isHostNoticeFor, runOutcomeNoticeText } from './issue-run-notice-text.ts';
import type { IssueRunOutcome } from './issue-run-outcome.ts';
import { hasIssueHandoff } from './issue-run-silence.ts';
import { RuleDirectoryService } from './rule-directory.service.ts';

type IssueExecutionSettledEvent = Extract<IssueDomainEvent, { type: 'issue-execution-settled' }>;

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
    if (event.fromCancellation === true) {
      return;
    }
    const issue = await this.issues.findById(orgId, event.issueId);
    if (!issue || issue.archivedAt !== null) {
      return;
    }
    const board = await this.boards.findById(orgId, issue.boardId);
    if (!board) {
      return;
    }
    const category = board.statuses.find((status) => status.key === issue.statusKey)?.category;
    if (category !== 'started') {
      return;
    }
    const comments = await this.comments.listByIssue(orgId, issue.id);
    if (
      event.outcome === 'completed' &&
      !(await this.isSilentCompletion(orgId, issue, event, comments))
    ) {
      return;
    }
    if (comments.some((comment) => isHostNoticeFor(comment.body, event.runId))) {
      return;
    }
    const now = new Date().toISOString();
    const body = hostNoticeBody(event.runId, runOutcomeNoticeText(outcomeOf(event)));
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
      body,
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
      await this.notify(orgId, issue, board, event);
    }
  }

  private async isSilentCompletion(
    orgId: string,
    issue: IssueRecord,
    event: IssueExecutionSettledEvent,
    comments: readonly { createdAt: string }[],
  ): Promise<boolean> {
    const execution = await this.executions.findByRunId(orgId, event.runId);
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

  private async notify(
    orgId: string,
    issue: IssueRecord,
    board: IssueBoardRecord,
    event: IssueExecutionSettledEvent,
  ): Promise<void> {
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
    const outcome = outcomeOf(event);
    const input = {
      orgId,
      kind: 'agent' as const,
      sourceKind: 'issue' as const,
      sourceId: issue.id,
      title: notificationTitle(issue.title, outcome),
      text: runOutcomeNoticeText(outcome),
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
      await this.notifications.notify({ ...input, recipientActorIds: [] });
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

function assigneeActorIdOf(
  snapshot: RuleDirectorySnapshot,
  assigneeAgentId: string | null,
): string | null {
  if (assigneeAgentId === null) {
    return null;
  }
  return (
    snapshot.actors.find((actor) => actor.kind === 'agent' && actor.refId === assigneeAgentId)
      ?.id ?? null
  );
}

function outcomeOf(event: IssueExecutionSettledEvent): IssueRunOutcome {
  return {
    kind: event.outcome,
    ...(event.message === undefined ? {} : { message: event.message }),
    ...(event.code === undefined ? {} : { code: event.code }),
    ...(event.report === undefined ? {} : { report: event.report }),
  };
}

function notificationTitle(issueTitle: string, outcome: IssueRunOutcome): string {
  switch (outcome.kind) {
    case 'budget-exhausted':
      return `Run out of budget: ${issueTitle}`;
    case 'failed':
      return `Run failed: ${issueTitle}`;
    case 'cancelled':
      return `Run cancelled: ${issueTitle}`;
    case 'completed':
      return `Run completed silently: ${issueTitle}`;
  }
}

async function collectDescendants(
  lifecycle: RunLifecycleStore,
  parentRunId: string,
  runIds: Set<string>,
): Promise<void> {
  const children = await lifecycle.childrenByParent(parentRunId);
  for (const child of children) {
    if (runIds.has(child.runId)) {
      continue;
    }
    runIds.add(child.runId);
    await collectDescendants(lifecycle, child.runId, runIds);
  }
}
