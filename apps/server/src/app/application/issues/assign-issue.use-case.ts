import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { AssignIssueBody, AssignIssueResponse } from '@harnesys/contracts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { CollaborationActorResolver } from '../actors/collaboration-actor.resolver.ts';
import { AssignmentService } from './assignment.service.ts';
import { IssueAssignmentDispatchService } from './dispatch-assigned-agent.ts';
import { IssuePublicService } from './issue-public.service.ts';

export interface AssignIssueRequest {
  principal?: Principal;
  orgId: string;
  issueId: string;
  body: AssignIssueBody;
  actorAgentId?: string | null;
}

@Injectable()
export class AssignIssueUseCase {
  constructor(
    private readonly assignments: AssignmentService,
    private readonly dispatch: IssueAssignmentDispatchService,
    private readonly publics: IssuePublicService,
    private readonly actingActors: CollaborationActorResolver,
    private readonly issues: IssueRepositoryPort,
  ) {}

  async execute(request: AssignIssueRequest): Promise<AssignIssueResponse> {
    if (
      request.principal !== undefined &&
      !authorize(request.principal, 'desk.write', { orgId: request.orgId })
    ) {
      throw new ForbiddenException('desk.write capability is required');
    }
    const byActorId = await this.actingActors.resolveRequired({
      orgId: request.orgId,
      ...(request.principal === undefined ? {} : { principal: request.principal }),
      ...(request.actorAgentId === undefined ? {} : { agentId: request.actorAgentId }),
    });
    const result = await this.assignments.assign({
      orgId: request.orgId,
      issueId: request.issueId,
      target: request.body.target,
      byActorId,
      reason: 'manual',
      note: request.body.note ?? null,
      stopActiveRun: request.body.stopActiveRun === true,
    });
    const issue = await this.dispatch.dispatchIfStarted({
      orgId: request.orgId,
      issue: await this.clearStaleBlock(result.issue),
      explicit: true,
      ...(request.actorAgentId === undefined ? {} : { actorAgentId: request.actorAgentId }),
    });
    return { issue: await this.publics.one(request.orgId, issue) };
  }

  private async clearStaleBlock(issue: IssueRecord): Promise<IssueRecord> {
    if (
      issue.assigneeAgentId === null ||
      (issue.blockedReason === null && issue.retryAt === null)
    ) {
      return issue;
    }
    return await this.issues.update(issue.orgId, issue.id, {
      blockedReason: null,
      retryAt: null,
      updatedAt: new Date().toISOString(),
    });
  }
}
