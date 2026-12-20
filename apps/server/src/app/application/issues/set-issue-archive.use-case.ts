import { Injectable } from '@harnesys/brix';
import type { IssuePublic } from '@harnesys/contracts';
import { IssueNotFoundException } from '../../domain/issue/issue.error.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { BoardScriptRunService } from './board-script-run.service.ts';
import { BoardWorkflowRunService } from './board-workflow-run.service.ts';
import { IssuePublicService } from './issue-public.service.ts';

export interface SetIssueArchiveRequest {
  orgId: string;
  issueId: string;
  archived: boolean;
}

@Injectable()
export class SetIssueArchiveUseCase {
  constructor(
    private readonly issues: IssueRepositoryPort,
    private readonly events: IssueEventsPort,
    private readonly publics: IssuePublicService,
    private readonly scripts?: BoardScriptRunService,
    private readonly workflows?: BoardWorkflowRunService,
  ) {}

  async execute(request: SetIssueArchiveRequest): Promise<{ issue: IssuePublic }> {
    const issue = await this.issues.findById(request.orgId, request.issueId);
    if (!issue) {
      throw new IssueNotFoundException(request.issueId);
    }
    const now = new Date().toISOString();
    const updated = await this.issues.update(request.orgId, issue.id, {
      archivedAt: request.archived ? (issue.archivedAt ?? now) : null,
      updatedAt: now,
    });
    if (request.archived) {
      await this.scripts?.cancelForIssue(request.orgId, issue.id, {
        reason: 'issue archived',
        discard: true,
      });
      await this.workflows?.cancelForIssue(request.orgId, issue.id, {
        reason: 'issue archived',
        discard: true,
      });
    }
    const latest = (await this.issues.findById(request.orgId, issue.id)) ?? updated;
    this.events.emit(request.orgId, { type: 'issue', issue: latest });
    return { issue: await this.publics.one(request.orgId, latest) };
  }
}
