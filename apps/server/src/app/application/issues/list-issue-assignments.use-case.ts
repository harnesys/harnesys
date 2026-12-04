import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { IssueAssignmentPublic, ListIssueAssignmentsResponse } from '@harnesys/contracts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { IssueNotFoundException } from '../../domain/issue/issue.error.ts';
import { IssueAssignmentPort } from '../../domain/issue/issue-assignment.port.ts';
import type { IssueAssignmentRecord } from '../../domain/issue/issue-assignment.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';

export interface ListIssueAssignmentsRequest {
  principal: Principal;
  orgId: string;
  issueId: string;
}

@Injectable()
export class ListIssueAssignmentsUseCase {
  constructor(
    private readonly issues: IssueRepositoryPort,
    private readonly assignments: IssueAssignmentPort,
  ) {}

  async execute(request: ListIssueAssignmentsRequest): Promise<ListIssueAssignmentsResponse> {
    if (!authorize(request.principal, 'desk.read', { orgId: request.orgId })) {
      throw new ForbiddenException('desk.read capability is required');
    }
    if ((await this.issues.findById(request.orgId, request.issueId)) === undefined) {
      throw new IssueNotFoundException(request.issueId);
    }
    const rows = await this.assignments.listByIssue(request.orgId, request.issueId);
    return { items: rows.map(toPublic) };
  }
}

function toPublic(record: IssueAssignmentRecord): IssueAssignmentPublic {
  return {
    id: record.id,
    issueId: record.issueId,
    from: record.from,
    to: record.to,
    by: record.by,
    reason: record.reason,
    ruleId: record.ruleId,
    escalationEventId: record.escalationEventId,
    note: record.note,
    createdAt: record.createdAt,
  };
}
