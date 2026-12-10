import { Injectable } from '@harnesys/brix';
import type { EscalationEventKind } from '@harnesys/contracts';
import type { DepartmentRecord } from '../../domain/department/department.ts';
import { DepartmentMembershipPort } from '../../domain/department/department-membership.port.ts';
import { EscalationSubjectsPort } from '../../domain/escalation/escalation.port.ts';
import type {
  EscalationPolicyRecord,
  EscalationSubjectCandidate,
} from '../../domain/escalation/escalation.ts';
import { winningEscalationPolicy } from '../../domain/escalation/escalation-policy.ts';
import { winningEscalationStatusAgedPolicy } from '../../domain/escalation/escalation-status-aged.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import {
  IssueBoardNotFoundException,
  IssueNotFoundException,
} from '../../domain/issue/issue.error.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';

export interface IssueEventContext {
  event: EscalationEventKind;
  candidate: EscalationSubjectCandidate;
  policy: EscalationPolicyRecord | null;
  reason: string | null;
}

export interface ResolvedIssueEvent {
  issue: IssueRecord;
  board: IssueBoardRecord;
  context: IssueEventContext | null;
}

@Injectable()
export class EscalationIssueContextService {
  constructor(
    private readonly subjects: EscalationSubjectsPort,
    private readonly issues: IssueRepositoryPort,
    private readonly boards: IssueBoardRepositoryPort,
    private readonly executions: IssueExecutionPort,
    private readonly memberships: DepartmentMembershipPort,
  ) {}

  async previewCandidate(input: {
    orgId: string;
    issueId: string;
  }): Promise<EscalationSubjectCandidate> {
    const issue = await this.requireIssue(input.orgId, input.issueId);
    const board = await this.requireBoard(input.orgId, issue.boardId);
    return {
      subjectKind: 'issue',
      subjectId: issue.id,
      anchorAt: new Date().toISOString(),
      owningDepartmentId: await this.owningDepartmentId({
        orgId: input.orgId,
        issue,
        board,
      }),
      assigneeActorId: issue.assigneeActorId,
      responsibleAgentId: null,
    };
  }

  async resolve(input: {
    orgId: string;
    issueId: string;
    policies: readonly EscalationPolicyRecord[];
    departments: readonly DepartmentRecord[];
    requestedEvent?: EscalationEventKind;
  }): Promise<ResolvedIssueEvent> {
    const issue = await this.requireIssue(input.orgId, input.issueId);
    const board = await this.requireBoard(input.orgId, issue.boardId);
    const owningDepartmentId = await this.owningDepartmentId({
      orgId: input.orgId,
      issue,
      board,
    });
    const category = board.statuses.find((status) => status.key === issue.statusKey)?.category;
    const open = issue.archivedAt === null && issue.closedAt === null;
    const statusAgedWinner = winningEscalationStatusAgedPolicy({
      policies: input.policies,
      statusKey: issue.statusKey,
      boardId: board.id,
      owningDepartmentId,
      departments: input.departments,
    });
    const events =
      input.requestedEvent === undefined
        ? await this.detectEvents({ orgId: input.orgId, issue, category, open, statusAgedWinner })
        : [input.requestedEvent];
    for (const event of events) {
      const context = await this.resolveEvent({
        orgId: input.orgId,
        issueId: issue.id,
        event,
        policies: input.policies,
        departments: input.departments,
        owningDepartmentId,
        statusAgedWinner,
        requested: input.requestedEvent !== undefined,
      });
      if (context !== null) {
        return { issue, board, context };
      }
    }
    return { issue, board, context: null };
  }

  private async resolveEvent(input: {
    orgId: string;
    issueId: string;
    event: EscalationEventKind;
    policies: readonly EscalationPolicyRecord[];
    departments: readonly DepartmentRecord[];
    owningDepartmentId: string | null;
    statusAgedWinner: EscalationPolicyRecord | null;
    requested: boolean;
  }): Promise<IssueEventContext | null> {
    const provider = this.subjects.forEvent(input.event);
    const candidate = await provider.findSubject(input.orgId, input.issueId);
    if (candidate === null) {
      return null;
    }
    const policy =
      input.event === 'issue.status_aged'
        ? input.statusAgedWinner
        : winningEscalationPolicy({
            policies: input.policies,
            event: input.event,
            owningDepartmentId: input.owningDepartmentId,
            departments: input.departments,
          });
    if (!input.requested && policy === null) {
      return null;
    }
    return {
      event: input.event,
      candidate,
      policy,
      reason: policy === null ? `No ${input.event} escalation policy covers this issue` : null,
    };
  }

  private async detectEvents(input: {
    orgId: string;
    issue: IssueRecord;
    category: string | undefined;
    open: boolean;
    statusAgedWinner: EscalationPolicyRecord | null;
  }): Promise<EscalationEventKind[]> {
    const events: EscalationEventKind[] = [];
    const started = input.category === 'started';
    if (input.open && started && input.issue.assigneeActorId === null) {
      events.push('issue.unassigned');
    }
    if (input.open && started && input.issue.assigneeActorId !== null) {
      const active = await this.executions.findActiveByIssue(input.orgId, input.issue.id);
      if (active === null) {
        events.push('issue.stalled');
      }
    }
    if (
      input.open &&
      input.issue.dueDate !== null &&
      input.category !== 'finished' &&
      input.category !== 'cancelled'
    ) {
      events.push('issue.overdue');
    }
    if (input.open && input.issue.statusEnteredAt !== null && input.statusAgedWinner !== null) {
      events.push('issue.status_aged');
    }
    return events;
  }

  private async owningDepartmentId(input: {
    orgId: string;
    issue: IssueRecord;
    board: IssueBoardRecord;
  }): Promise<string | null> {
    return await issueOwningDepartmentId(this.memberships, input);
  }

  private async requireIssue(orgId: string, issueId: string): Promise<IssueRecord> {
    const issue = await this.issues.findById(orgId, issueId);
    if (issue === undefined) {
      throw new IssueNotFoundException(issueId);
    }
    return issue;
  }

  private async requireBoard(orgId: string, boardId: string): Promise<IssueBoardRecord> {
    const board = await this.boards.findById(orgId, boardId);
    if (board === undefined) {
      throw new IssueBoardNotFoundException(boardId);
    }
    return board;
  }
}

export async function issueOwningDepartmentId(
  memberships: Pick<DepartmentMembershipPort, 'listByActor'>,
  input: {
    orgId: string;
    issue: IssueRecord;
    board: { departmentId?: string | null };
  },
): Promise<string | null> {
  if (input.board.departmentId !== null && input.board.departmentId !== undefined) {
    return input.board.departmentId;
  }
  if (input.issue.assigneeActorId === null) {
    return null;
  }
  const primary = (await memberships.listByActor(input.orgId, input.issue.assigneeActorId)).find(
    (member) => member.isPrimary,
  );
  return primary?.departmentId ?? null;
}
