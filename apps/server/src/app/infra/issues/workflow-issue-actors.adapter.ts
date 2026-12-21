import { Injectable } from '@harnesys/brix';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import {
  type WorkflowIssueActors,
  WorkflowIssueActorsPort,
} from '../../domain/workflow/run/workflow-issue-actors.port.ts';

@Injectable()
export class WorkflowIssueActorsAdapter extends WorkflowIssueActorsPort {
  constructor(private readonly issues: IssueRepositoryPort) {
    super();
  }

  override async lookup(orgId: string, issueId: string): Promise<WorkflowIssueActors | null> {
    const issue = await this.issues.findById(orgId, issueId);
    if (issue === undefined) {
      return null;
    }
    return {
      assigneeActorId: issue.assigneeActorId,
      authorActorId: issue.createdByActorId,
    };
  }
}
