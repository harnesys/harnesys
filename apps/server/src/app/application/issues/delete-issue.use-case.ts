import { Injectable } from '@harnesys/brix';
import { IssueNotFoundException } from '../../domain/issue/issue.error.ts';
import { issueDir } from '../../domain/issue/issue-attachment.ts';
import { IssueAttachmentStoragePort } from '../../domain/issue/issue-attachment-storage.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { IssueRunControlPort } from '../../domain/issue/issue-run-control.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { DeleteThreadUseCase } from '../threads/delete-thread.use-case.ts';
import { BoardScriptRunService } from './board-script-run.service.ts';
import { BoardWorkflowRunService } from './board-workflow-run.service.ts';

export interface DeleteIssueRequest {
  orgId: string;
  issueId: string;
}

@Injectable()
export class DeleteIssueUseCase {
  constructor(
    private readonly issues: IssueRepositoryPort,
    private readonly storage: IssueAttachmentStoragePort,
    private readonly layout: HostFsLayoutPort,
    private readonly events: IssueEventsPort,
    private readonly deleteThread: DeleteThreadUseCase,
    private readonly runControl: IssueRunControlPort,
    private readonly scripts?: BoardScriptRunService,
    private readonly workflows?: BoardWorkflowRunService,
  ) {}

  async execute(request: DeleteIssueRequest): Promise<void> {
    const issue = await this.issues.findById(request.orgId, request.issueId);
    if (!issue) {
      throw new IssueNotFoundException(request.issueId);
    }
    await this.runControl.stopActiveRun({
      orgId: request.orgId,
      issueId: issue.id,
      reason: { kind: 'issue-deleted' },
      comment: false,
    });
    const now = new Date().toISOString();
    await this.issues.update(request.orgId, issue.id, {
      archivedAt: issue.archivedAt ?? now,
      updatedAt: now,
    });
    await this.scripts?.cancelForIssue(request.orgId, issue.id, {
      reason: 'issue deleted',
      discard: true,
    });
    await this.workflows?.cancelForIssue(request.orgId, issue.id, {
      reason: 'issue deleted',
      discard: true,
    });
    await this.deleteThread.deleteByIssue(request.orgId, issue.id);
    await this.storage.removeAll(issueDir(this.layout, request.orgId, issue.id));
    await this.issues.delete(request.orgId, issue.id);
    this.events.emit(request.orgId, {
      type: 'issue-deleted',
      issueId: issue.id,
      boardId: issue.boardId,
    });
  }
}
