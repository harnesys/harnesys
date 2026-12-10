import { Injectable, Logger } from '@harnesys/brix';
import type { EscalationEventKind, NotificationField } from '@harnesys/contracts';
import type { ApprovalRecord } from '../../domain/approval/approval.ts';
import { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import type {
  EscalationEventRecord,
  EscalationPolicyRecord,
  EscalationStepRecord,
  EscalationSubjectCandidate,
} from '../../domain/escalation/escalation.ts';
import { ESCALATION_MAX_NOTIFY_RECIPIENTS } from '../../domain/escalation/escalation-policy.ts';
import type { EscalationDirectorySnapshot } from '../../domain/escalation/escalation-target-resolver.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { AssignmentService } from '../issues/assignment.service.ts';
import { IssueAssignmentDispatchService } from '../issues/dispatch-assigned-agent.ts';
import { UpdateIssueStatusUseCase } from '../issues/update-issue-status.use-case.ts';
import { NotificationService } from '../notifications/notification.service.ts';
import { EscalationTargetsService } from './escalation-targets.service.ts';

export interface EscalationActionInput {
  orgId: string;
  policy: EscalationPolicyRecord;
  step: EscalationStepRecord;
  event: EscalationEventRecord;
  subject: EscalationSubjectCandidate;
  snapshot: EscalationDirectorySnapshot;
}

export interface EscalationActionResult {
  state: 'done' | 'skipped' | 'failed';
  targetActorId: string | null;
  detail: string;
  lastError: string | null;
}

@Injectable()
export class EscalationActionService {
  private readonly log: Logger;

  constructor(
    private readonly assignment: AssignmentService,
    private readonly dispatch: IssueAssignmentDispatchService,
    private readonly updateStatus: UpdateIssueStatusUseCase,
    private readonly issues: IssueRepositoryPort,
    private readonly approvals: ApprovalStorePort,
    private readonly notifications: NotificationService,
    private readonly targets: EscalationTargetsService,
    logger: Logger,
  ) {
    this.log = logger.child('escalation-action');
  }

  async execute(input: EscalationActionInput): Promise<EscalationActionResult> {
    switch (input.step.action.kind) {
      case 'notify':
        return await this.notify(input);
      case 'assign':
        return await this.assign(input);
      case 'set_status':
        return await this.setStatus(input);
    }
  }

  private async notify(input: EscalationActionInput): Promise<EscalationActionResult> {
    const resolution = this.targets.resolveWithSnapshot({
      snapshot: input.snapshot,
      target: input.step.target,
      action: input.step.action,
      subject: input.subject,
    });
    if (resolution.actors.length === 0) {
      return {
        state: 'skipped',
        targetActorId: null,
        detail: resolution.reason ?? 'no target',
        lastError: null,
      };
    }
    const content = await this.notificationContent(input);
    const recipients = resolution.actors.slice(0, ESCALATION_MAX_NOTIFY_RECIPIENTS);
    const truncated = resolution.actors.length > recipients.length;
    let delivered = 0;
    let duplicates = 0;
    let failed = 0;
    for (const actor of recipients) {
      const result = await this.notifications.notify({
        orgId: input.orgId,
        kind: 'escalation',
        sourceKind: input.subject.subjectKind,
        sourceId: input.subject.subjectId,
        title: content.title,
        text: content.text,
        fields: content.fields,
        dedupeKey: `escalation:${input.event.id}:${actor.id}`,
        recipientActorIds: [actor.id],
      });
      delivered += result.delivered;
      duplicates += result.duplicates;
      failed += result.failed;
    }
    if (failed > 0) {
      this.log.warn(
        { orgId: input.orgId, eventId: input.event.id, failed, delivered, duplicates },
        'escalation.notify.failed',
      );
    }
    if (delivered + duplicates === 0) {
      return {
        state: 'failed',
        targetActorId: null,
        detail: 'notify-failed',
        lastError: 'notification delivery failed for every recipient',
      };
    }
    return {
      state: 'done',
      targetActorId: resolution.actors.length === 1 ? (resolution.actors[0]?.id ?? null) : null,
      detail: `notified:${delivered}:${duplicates}${truncated ? ':truncated' : ''}`,
      lastError: null,
    };
  }

  private async assign(input: EscalationActionInput): Promise<EscalationActionResult> {
    const resolution = this.targets.resolveWithSnapshot({
      snapshot: input.snapshot,
      target: input.step.target,
      action: input.step.action,
      subject: input.subject,
    });
    const target = resolution.actors[0];
    if (target === undefined) {
      return {
        state: 'skipped',
        targetActorId: null,
        detail: resolution.reason ?? 'no target',
        lastError: null,
      };
    }
    const issue = await this.requireIssue(input.orgId, input.subject.subjectId);
    if (issue.assigneeActorId === target.id) {
      return {
        state: 'skipped',
        targetActorId: target.id,
        detail: 'same-assignee',
        lastError: null,
      };
    }
    const assigned = await this.assignment.assign({
      orgId: input.orgId,
      issueId: issue.id,
      target: { kind: 'actor', actorId: target.id },
      byActorId: null,
      reason: 'escalation',
      escalationEventId: input.event.id,
      note: `escalation step ${input.step.position + 1}`,
    });
    if (assigned.changed) {
      await this.dispatch.dispatchIfStarted({ orgId: input.orgId, issue: assigned.issue });
    }
    return {
      state: 'done',
      targetActorId: target.id,
      detail: `assigned:${target.id}`,
      lastError: null,
    };
  }

  private async setStatus(input: EscalationActionInput): Promise<EscalationActionResult> {
    if (input.step.action.kind !== 'set_status') {
      throw new Error(`escalation step ${input.step.id} is not a set_status action`);
    }
    const issue = await this.requireIssue(input.orgId, input.subject.subjectId);
    const statusKey = input.step.action.statusKey;
    if (issue.statusKey === statusKey) {
      return {
        state: 'skipped',
        targetActorId: null,
        detail: 'same-status',
        lastError: null,
      };
    }
    await this.updateStatus.execute({
      orgId: input.orgId,
      issueId: issue.id,
      body: { statusKey },
    });
    return {
      state: 'done',
      targetActorId: null,
      detail: `status:${statusKey}`,
      lastError: null,
    };
  }

  private async notificationContent(input: EscalationActionInput): Promise<{
    title: string;
    text: string;
    fields: NotificationField[];
  }> {
    if (input.subject.subjectKind === 'approval') {
      const approval = await this.requireApproval(input.orgId, input.subject.subjectId);
      return approvalContent(input.orgId, input.policy.event, approval, input.step);
    }
    const issue = await this.requireIssue(input.orgId, input.subject.subjectId);
    return issueContent(input.orgId, input.policy.event, issue, input.step);
  }

  private async requireIssue(orgId: string, issueId: string): Promise<IssueRecord> {
    const issue = await this.issues.findById(orgId, issueId);
    if (issue === undefined) {
      throw new Error(`escalation subject issue not found: ${issueId}`);
    }
    return issue;
  }

  private async requireApproval(orgId: string, approvalId: string): Promise<ApprovalRecord> {
    const approval = await this.approvals.get(orgId, approvalId);
    if (approval === null) {
      throw new Error(`escalation subject approval not found: ${approvalId}`);
    }
    return approval;
  }
}

function issueContent(
  orgId: string,
  event: EscalationEventKind,
  issue: IssueRecord,
  step: EscalationStepRecord,
): { title: string; text: string; fields: NotificationField[] } {
  const href = `/o/${encodeURIComponent(orgId)}/board/${encodeURIComponent(issue.boardId)}?issue=${encodeURIComponent(issue.id)}`;
  const title = escalationTitle(event, issue.title);
  return {
    title,
    text: escalationText(event, issue.title),
    fields: [
      { label: 'Issue', value: issue.title, href },
      { label: 'Status', value: issue.statusKey },
      { label: 'Step', value: String(step.position + 1) },
    ],
  };
}

function approvalContent(
  orgId: string,
  event: EscalationEventKind,
  approval: ApprovalRecord,
  step: EscalationStepRecord,
): { title: string; text: string; fields: NotificationField[] } {
  const href = `/o/${encodeURIComponent(orgId)}/inbox?approval=${encodeURIComponent(approval.id)}`;
  return {
    title: `Approval still waiting: ${approval.question}`,
    text: `The ${event} escalation is at step ${step.position + 1}. Decide the approval or reassign it in the inbox.`,
    fields: [
      { label: 'Approval', value: approval.question, href },
      { label: 'Agent', value: approval.agentId },
      { label: 'Step', value: String(step.position + 1) },
    ],
  };
}

function escalationTitle(event: EscalationEventKind, issueTitle: string): string {
  switch (event) {
    case 'issue.unassigned':
      return `Started issue has no assignee: ${issueTitle}`;
    case 'issue.stalled':
      return `Issue stalled: ${issueTitle}`;
    case 'issue.overdue':
      return `Issue overdue: ${issueTitle}`;
    case 'issue.status_aged':
      return `Issue stuck in a watched status: ${issueTitle}`;
    case 'approval.pending':
      return `Approval still waiting: ${issueTitle}`;
  }
}

function escalationText(event: EscalationEventKind, issueTitle: string): string {
  switch (event) {
    case 'issue.unassigned':
      return `“${issueTitle}” is in a started column with no assignee. Assign it to a person or agent, or move it back to the backlog.`;
    case 'issue.stalled':
      return `“${issueTitle}” is assigned and started but has no reserved or active execution. Check the agent, nudge the run, or reassign the card.`;
    case 'issue.overdue':
      return `“${issueTitle}” is past its due date and is not finished. Update the due date, assign it, or move it to done.`;
    case 'issue.status_aged':
      return `“${issueTitle}” has been sitting in a watched status for a while. Move it forward, reassign it, or adjust the watchdog policy.`;
    case 'approval.pending':
      return `“${issueTitle}” is still waiting for a decision. Open the inbox to approve or decline it.`;
  }
}
