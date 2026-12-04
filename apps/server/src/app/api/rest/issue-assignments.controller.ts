import { Body, Controller, Get, HttpCode, Param, Post, UseGuards } from '@harnesys/brix';
import type {
  AssignIssueBody,
  AssignIssueResponse,
  ListIssueAssignmentsResponse,
  UnassignIssueBody,
} from '@harnesys/contracts';
import { AssignIssueBodySchema, UnassignIssueBodySchema } from '@harnesys/contracts';
import { AssignIssueUseCase } from '../../application/issues/assign-issue.use-case.ts';
import { ListIssueAssignmentsUseCase } from '../../application/issues/list-issue-assignments.use-case.ts';
import { UnassignIssueUseCase } from '../../application/issues/unassign-issue.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { DeskReadGuard, DeskWriteGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/issues')
export class IssueAssignmentsController {
  constructor(
    private readonly assignIssue: AssignIssueUseCase,
    private readonly unassignIssue: UnassignIssueUseCase,
    private readonly listAssignments: ListIssueAssignmentsUseCase,
  ) {}

  @UseGuards(DeskWriteGuard)
  @Post(':issueId/assign')
  assign(
    @Param('orgId') orgId: string,
    @Param('issueId') issueId: string,
    @SessionPrincipal() principal: Principal,
    @Body(AssignIssueBodySchema) body: AssignIssueBody,
  ): Promise<AssignIssueResponse> {
    return this.assignIssue.execute({ principal, orgId, issueId, body });
  }

  @UseGuards(DeskWriteGuard)
  @Post(':issueId/unassign')
  @HttpCode(200)
  unassign(
    @Param('orgId') orgId: string,
    @Param('issueId') issueId: string,
    @SessionPrincipal() principal: Principal,
    @Body(UnassignIssueBodySchema) body: UnassignIssueBody,
  ): Promise<AssignIssueResponse> {
    return this.unassignIssue.execute({ principal, orgId, issueId, body });
  }

  @Get(':issueId/assignments')
  list(
    @Param('orgId') orgId: string,
    @Param('issueId') issueId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<ListIssueAssignmentsResponse> {
    return this.listAssignments.execute({ principal, orgId, issueId });
  }
}
