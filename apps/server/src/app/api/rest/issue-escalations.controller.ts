import { Body, Controller, HttpCode, Param, Post, UseGuards } from '@harnesys/brix';
import type { EscalateIssueBody, EscalateIssueResponse } from '@harnesys/contracts';
import { EscalateIssueBodySchema } from '@harnesys/contracts';
import { EscalateIssueUseCase } from '../../application/escalation/escalate-issue.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { DeskReadGuard, DeskWriteGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/issues')
export class IssueEscalationsController {
  constructor(private readonly escalateIssue: EscalateIssueUseCase) {}

  @UseGuards(DeskWriteGuard)
  @Post(':issueId/escalate')
  @HttpCode(200)
  escalate(
    @Param('orgId') orgId: string,
    @Param('issueId') issueId: string,
    @SessionPrincipal() principal: Principal,
    @Body(EscalateIssueBodySchema) body: EscalateIssueBody,
  ): Promise<EscalateIssueResponse> {
    return this.escalateIssue.execute({ principal, orgId, issueId, body });
  }
}
