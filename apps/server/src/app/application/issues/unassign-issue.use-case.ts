import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { AssignIssueResponse, UnassignIssueBody } from '@harnesys/contracts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { CollaborationActorResolver } from '../actors/collaboration-actor.resolver.ts';
import { AssignmentService } from './assignment.service.ts';
import { IssuePublicService } from './issue-public.service.ts';

export interface UnassignIssueRequest {
  principal?: Principal;
  orgId: string;
  issueId: string;
  body: UnassignIssueBody;
  actorAgentId?: string | null;
}

@Injectable()
export class UnassignIssueUseCase {
  constructor(
    private readonly assignments: AssignmentService,
    private readonly publics: IssuePublicService,
    private readonly actingActors: CollaborationActorResolver,
  ) {}

  async execute(request: UnassignIssueRequest): Promise<AssignIssueResponse> {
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
    const result = await this.assignments.unassign({
      orgId: request.orgId,
      issueId: request.issueId,
      byActorId,
      reason: 'manual',
      note: request.body.note ?? null,
      stopActiveRun: request.body.stopActiveRun === true,
    });
    return { issue: await this.publics.one(request.orgId, result.issue) };
  }
}
