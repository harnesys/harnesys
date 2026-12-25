import type { FeedBlock, FeedSeverity } from '@harnesys/contracts';
import { PublishFeedEntryUseCase } from '../../application/feeds/publish-feed-entry.use-case.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type {
  IssueChangeKind,
  IssueCommentEvent,
  IssueDomainEvent,
  IssueRunOutcomeKind,
} from '../../domain/issue/issue-events.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { clip, type FieldEntry, formatDuration } from './feed-events.helpers.ts';

type IssueExecutionSettledEvent = Extract<IssueDomainEvent, { type: 'issue-execution-settled' }>;

const ISSUE_EVENT_TYPES: Record<IssueChangeKind, string> = {
  created: 'issue.created',
  status: 'issue.status_changed',
  closed: 'issue.closed',
  reopened: 'issue.reopened',
  comment: 'issue.commented',
  assignment: 'issue.assigned',
  attachment: 'issue.attachment_added',
  updated: 'issue.updated',
};

export class IssueFeedEventsPublisher {
  constructor(
    private readonly publisher: PublishFeedEntryUseCase,
    private readonly issues: IssueRepositoryPort,
  ) {}

  async handle(orgId: string, event: IssueDomainEvent): Promise<void> {
    if (event.type === 'issue') {
      await this.publishIssueEvent(orgId, event.issue, event.change, event.comment);
      return;
    }
    if (event.type === 'issue-deleted') {
      await this.publishIssueDeleted(orgId, event.issueId, event.boardId);
      return;
    }
    if (event.type === 'issue-execution-settled') {
      await this.publishIssueExecutionSettled(orgId, event);
    }
  }

  private async publishIssueEvent(
    orgId: string,
    issue: IssueRecord,
    change: IssueChangeKind | undefined,
    comment: IssueCommentEvent | undefined,
  ): Promise<void> {
    const kind = change ?? 'updated';
    const authorAgentId = comment?.authorAgentId;
    const actorKind = authorAgentId === undefined ? 'system' : 'agent';
    const actorLabel = authorAgentId ?? 'System';
    const severity = issueSeverity(kind);
    const dedupeKey = `issue:${issue.id}:${kind}:${issue.updatedAt}${comment !== undefined ? `:${comment.id}` : ''}`;
    await this.publisher.execute({
      orgId,
      actorId: null,
      actorKind,
      actorLabel,
      eventType: ISSUE_EVENT_TYPES[kind],
      title: issue.title,
      body: comment?.text ?? '',
      blocks: issueBlocks(issue),
      ...(severity !== undefined ? { severity } : {}),
      tags: issueTags(issue),
      facets: {
        sourceId: issue.sourceId,
        boardId: issue.boardId,
        agentId: authorAgentId ?? issue.assigneeAgentId ?? null,
      },
      refs: {
        issueId: issue.id,
        boardId: issue.boardId,
        sourceId: issue.sourceId,
      },
      dedupeKey,
    });
  }

  private async publishIssueDeleted(
    orgId: string,
    issueId: string,
    boardId: string,
  ): Promise<void> {
    await this.publisher.execute({
      orgId,
      actorId: null,
      actorKind: 'system',
      actorLabel: 'System',
      eventType: 'issue.deleted',
      title: 'Issue deleted',
      body: `Issue ${issueId} was deleted.`,
      facets: { boardId },
      refs: { issueId, boardId },
      dedupeKey: `issue-deleted:${issueId}`,
    });
  }

  private async publishIssueExecutionSettled(
    orgId: string,
    event: IssueExecutionSettledEvent,
  ): Promise<void> {
    const issue = await this.findIssue(orgId, event.issueId);
    const title = `Issue execution ${event.outcome}: ${issue?.title ?? event.issueId}`;
    const body = event.report ?? event.message ?? event.verdict ?? '';
    const blocks: FeedBlock[] = [{ type: 'fields', fields: executionFields(event) }];
    await this.publisher.execute({
      orgId,
      actorId: null,
      actorKind: 'agent',
      actorLabel: event.agentId,
      eventType: 'issue.execution_settled',
      title,
      body,
      blocks,
      severity: executionSeverity(event.outcome),
      tags: [event.outcome],
      facets: {
        sourceId: issue?.sourceId ?? null,
        boardId: issue?.boardId ?? null,
        agentId: event.agentId,
      },
      refs: {
        issueId: event.issueId,
        boardId: issue?.boardId ?? null,
      },
      dedupeKey: `issue-settled:${event.issueId}:${event.runId}`,
    });
  }

  private async findIssue(orgId: string, issueId: string): Promise<IssueRecord | undefined> {
    try {
      return await this.issues.findById(orgId, issueId);
    } catch {
      return undefined;
    }
  }
}

function issueBlocks(issue: IssueRecord): FeedBlock[] {
  return [{ type: 'fields', fields: issueFields(issue) }];
}

function issueFields(issue: IssueRecord): FieldEntry[] {
  const fields: FieldEntry[] = [
    { label: 'Status', value: clip(issue.statusKey) },
    { label: 'Priority', value: clip(String(issue.priority)) },
  ];
  const assignee = issue.assignee?.displayName ?? issue.assigneeAgentId ?? issue.assigneeActorId;
  if (assignee !== null && assignee !== undefined && assignee.length > 0) {
    fields.push({ label: 'Assignee', value: clip(assignee) });
  }
  return fields;
}

function issueTags(issue: IssueRecord): string[] {
  return [...issue.labels, `status:${issue.statusKey}`, `priority:${String(issue.priority)}`];
}

function issueSeverity(kind: IssueChangeKind): FeedSeverity | undefined {
  if (kind === 'closed') {
    return 'success';
  }
  if (kind === 'reopened') {
    return 'warning';
  }
  return undefined;
}

function executionSeverity(outcome: IssueRunOutcomeKind): FeedSeverity {
  if (outcome === 'completed') {
    return 'success';
  }
  if (outcome === 'cancelled') {
    return 'warning';
  }
  return 'error';
}

function executionFields(event: IssueExecutionSettledEvent): FieldEntry[] {
  const fields: FieldEntry[] = [{ label: 'Outcome', value: clip(event.outcome) }];
  if (event.verdict !== undefined && event.verdict !== null && event.verdict.length > 0) {
    fields.push({ label: 'Verdict', value: clip(event.verdict) });
  }
  fields.push({ label: 'Agent', value: clip(event.agentId) });
  const duration = formatDuration(event.startedAt, event.settledAt);
  if (duration !== null) {
    fields.push({ label: 'Duration', value: duration });
  }
  return fields;
}
