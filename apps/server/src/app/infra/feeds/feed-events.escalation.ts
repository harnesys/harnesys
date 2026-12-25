import type {
  EscalationEventState,
  FeedBlock,
  FeedEntryFacets,
  FeedSeverity,
} from '@harnesys/contracts';
import type { PublishFeedEntryUseCase } from '../../application/feeds/publish-feed-entry.use-case.ts';
import type { ApprovalRecord } from '../../domain/approval/approval.ts';
import type { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import type { EscalationEventRecord } from '../../domain/escalation/escalation.ts';
import type { EscalationEvent } from '../../domain/escalation/escalation-events.port.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { clip, type FieldEntry } from './feed-events.helpers.ts';

interface SubjectContext {
  label: string;
  issue: IssueRecord | undefined;
  approval: ApprovalRecord | undefined;
}

export class EscalationFeedEventsPublisher {
  constructor(
    private readonly publisher: PublishFeedEntryUseCase,
    private readonly issues: IssueRepositoryPort,
    private readonly approvals: ApprovalStorePort,
  ) {}

  async handle(orgId: string, event: EscalationEvent): Promise<void> {
    if (event.type !== 'finished') {
      return;
    }
    await this.publishFinished(orgId, event.event);
  }

  private async publishFinished(orgId: string, record: EscalationEventRecord): Promise<void> {
    const subject = await this.subjectContext(orgId, record);
    const severity = escalationSeverity(record.state);
    const fields = escalationFields(record, subject);
    const blocks: FeedBlock[] = [{ type: 'fields', fields }];
    const refs =
      record.subjectKind === 'issue'
        ? {
            issueId: record.subjectId,
            boardId: subject.issue?.boardId ?? null,
          }
        : {
            approvalId: record.subjectId,
            threadId: subject.approval?.threadId ?? null,
          };
    const facets: Partial<Pick<FeedEntryFacets, 'sourceId' | 'boardId' | 'agentId' | 'actorId'>> = {
      sourceId: subject.issue?.sourceId ?? null,
      boardId: subject.issue?.boardId ?? null,
      agentId:
        record.subjectKind === 'issue'
          ? (subject.issue?.assigneeAgentId ?? null)
          : (subject.approval?.agentId ?? null),
    };
    await this.publisher.execute({
      orgId,
      actorId: null,
      actorKind: 'system',
      actorLabel: 'Escalations',
      eventType: 'escalation.fired',
      title: `Escalation ${record.state}: ${clip(subject.label, 100)}`,
      body: escalationBody(record),
      blocks,
      severity,
      tags: [record.state, record.actionKind, record.subjectKind],
      facets,
      refs,
      occurredAt: record.finishedAt ?? record.claimedAt,
      dedupeKey: `escalation:${record.id}:${record.state}`,
    });
  }

  private async subjectContext(
    orgId: string,
    record: EscalationEventRecord,
  ): Promise<SubjectContext> {
    if (record.subjectKind === 'issue') {
      const issue = await this.findIssue(orgId, record.subjectId);
      return {
        label: issue?.title ?? record.subjectId,
        issue,
        approval: undefined,
      };
    }
    const approval = await this.findApproval(orgId, record.subjectId);
    return {
      label: approval?.question.trim() || record.subjectId,
      issue: undefined,
      approval: approval ?? undefined,
    };
  }

  private async findIssue(orgId: string, issueId: string): Promise<IssueRecord | undefined> {
    try {
      return await this.issues.findById(orgId, issueId);
    } catch {
      return undefined;
    }
  }

  private async findApproval(orgId: string, approvalId: string): Promise<ApprovalRecord | null> {
    try {
      return await this.approvals.get(orgId, approvalId);
    } catch {
      return null;
    }
  }
}

function escalationSeverity(state: EscalationEventState): FeedSeverity {
  if (state === 'failed') {
    return 'error';
  }
  if (state === 'skipped') {
    return 'info';
  }
  return 'warning';
}

function escalationBody(record: EscalationEventRecord): string {
  if (record.lastError !== null && record.lastError.length > 0) {
    return record.lastError;
  }
  return record.detail ?? '';
}

function escalationFields(record: EscalationEventRecord, subject: SubjectContext): FieldEntry[] {
  const fields: FieldEntry[] = [
    { label: 'Policy', value: clip(record.policyName) },
    { label: 'Subject', value: clip(subject.label) },
    { label: 'Subject kind', value: clip(record.subjectKind) },
    { label: 'Step', value: String(record.stepPosition + 1) },
    { label: 'Action', value: clip(record.actionKind) },
    { label: 'State', value: clip(record.state) },
  ];
  if (record.targetActorId !== null) {
    fields.push({ label: 'Target', value: clip(record.targetActorId) });
  }
  if (record.detail !== null && record.detail.length > 0) {
    fields.push({ label: 'Detail', value: clip(record.detail) });
  }
  if (record.lastError !== null && record.lastError.length > 0) {
    fields.push({ label: 'Error', value: clip(record.lastError) });
  }
  return fields;
}
