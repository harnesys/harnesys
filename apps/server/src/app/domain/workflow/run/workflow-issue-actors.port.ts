/** Optional lookup used to resolve issue-assignee/issue-author notification targets. */
export interface WorkflowIssueActors {
  assigneeActorId: string | null;
  authorActorId: string | null;
}

export abstract class WorkflowIssueActorsPort {
  abstract lookup(orgId: string, issueId: string): Promise<WorkflowIssueActors | null>;
}

export class NoopWorkflowIssueActors extends WorkflowIssueActorsPort {
  override async lookup(_orgId: string, _issueId: string): Promise<WorkflowIssueActors | null> {
    return null;
  }
}
