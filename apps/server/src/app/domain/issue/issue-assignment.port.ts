import type { IssueAssignmentInput } from './issue.ts';
import type { IssueAssignmentRecord, OpenAssignmentCount } from './issue-assignment.ts';

export abstract class IssueAssignmentPort {
  abstract write(input: IssueAssignmentInput): Promise<IssueAssignmentRecord>;
  abstract listByIssue(orgId: string, issueId: string): Promise<IssueAssignmentRecord[]>;
  abstract countOpenAssignments(
    orgId: string,
    actorIds: readonly string[],
  ): Promise<OpenAssignmentCount[]>;
}
