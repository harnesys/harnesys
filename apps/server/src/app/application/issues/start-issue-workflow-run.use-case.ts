import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { StartIssueWorkflowRunBody, WorkflowRun } from '@harnesys/contracts';
import { toActorRef } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import {
  IssueArchivedException,
  IssueBoardArchivedException,
  IssueBoardNotFoundException,
  IssueNotFoundException,
  IssueValidationException,
} from '../../domain/issue/issue.error.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { WorkflowDefinitionLookupPort } from '../../domain/issue/workflow-board.port.ts';
import { BoardWorkflowRunService } from './board-workflow-run.service.ts';

export interface StartIssueWorkflowRunRequest {
  orgId: string;
  issueId: string;
  principal?: Principal;
  body: StartIssueWorkflowRunBody;
}

@Injectable()
export class StartIssueWorkflowRunUseCase {
  constructor(
    private readonly issues: IssueRepositoryPort,
    private readonly boards: IssueBoardRepositoryPort,
    private readonly actors: ActorDirectoryPort,
    private readonly definitions: WorkflowDefinitionLookupPort,
    private readonly workflowRuns: BoardWorkflowRunService,
  ) {}

  async execute(request: StartIssueWorkflowRunRequest): Promise<{ run: WorkflowRun }> {
    if (
      request.principal !== undefined &&
      !authorize(request.principal, 'desk.write', { orgId: request.orgId })
    ) {
      throw new ForbiddenException('desk.write capability is required');
    }
    const { orgId, issueId, body } = request;
    const issue = await this.issues.findById(orgId, issueId);
    if (issue === undefined) {
      throw new IssueNotFoundException(issueId);
    }
    const board = await this.boards.findById(orgId, issue.boardId);
    if (board === undefined) {
      throw new IssueBoardNotFoundException(issue.boardId);
    }
    if (board.status === 'archived') {
      throw new IssueBoardArchivedException(board.id);
    }
    if (issue.archivedAt !== null) {
      throw new IssueArchivedException(issue.id);
    }
    const version = await this.resolveVersion(orgId, body);
    const initiator =
      request.principal === undefined || request.principal.kind !== 'user'
        ? null
        : await this.initiatorRef(orgId, request.principal.userId);
    const started = await this.workflowRuns.startCard({
      orgId,
      issue,
      workflowVersionId: version.versionId,
      workflowVersion: version.versionNumber,
      workflowName: version.name,
      body,
      initiator,
    });
    return { run: started.run };
  }

  private async resolveVersion(orgId: string, body: StartIssueWorkflowRunBody) {
    if (body.versionId !== undefined) {
      const version =
        (await this.definitions.resolvePublishedVersion?.({
          orgId,
          workflowId: body.workflowId,
          versionId: body.versionId,
        })) ??
        (await this.definitions
          .resolvePublished({
            orgId,
            workflowId: body.workflowId,
          })
          .then(async (active) => {
            if (active?.versionId !== body.versionId) {
              return undefined;
            }
            return active;
          }));
      if (version === undefined) {
        throw new IssueValidationException(
          `workflow ${body.workflowId} version ${body.versionId} is not a published version; publish it or omit versionId to use the active version`,
        );
      }
      return version;
    }
    const active = await this.definitions.resolvePublished({
      orgId,
      workflowId: body.workflowId,
    });
    if (active === undefined) {
      throw new IssueValidationException(
        `workflow ${body.workflowId} has no published version; publish the workflow before running it from a card`,
      );
    }
    return active;
  }

  private async initiatorRef(orgId: string, userId: string) {
    const actor = await this.actors.findByRef(orgId, 'user', userId);
    return actor === null ? null : toActorRef(actor);
  }
}
