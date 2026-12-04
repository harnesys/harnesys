import { Body, Controller, Param, Post, UseGuards } from '@harnesys/brix';
import type { RedispatchIssueBody, RedispatchIssueResponse } from '@harnesys/contracts';
import { RedispatchIssueBodySchema } from '@harnesys/contracts';
import { RedispatchIssueUseCase } from '../../application/issues/redispatch-issue.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { DeskReadGuard, DeskWriteGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/issues')
export class IssueDispatchController {
  constructor(private readonly redispatchIssue: RedispatchIssueUseCase) {}

  @UseGuards(DeskWriteGuard)
  @Post(':issueId/redispatch')
  async redispatch(
    @Param('orgId') orgId: string,
    @Param('issueId') issueId: string,
    @SessionPrincipal() principal: Principal,
    @Body(RedispatchIssueBodySchema) body: RedispatchIssueBody,
  ): Promise<RedispatchIssueResponse> {
    return { issue: await this.redispatchIssue.execute({ orgId, issueId, principal, body }) };
  }
}
