import { Body, Controller, Param, Patch, UseGuards } from '@harnesys/brix';
import type { ThreadSummary, UpdateThreadIssueBody } from '@harnesys/contracts';
import { UpdateThreadIssueBodySchema } from '@harnesys/contracts';
import { UpdateThreadIssueUseCase } from '../../application/threads/update-thread-issue.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { DeskReadGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/threads')
export class ThreadIssueController {
  constructor(private readonly updateThreadIssue: UpdateThreadIssueUseCase) {}

  @Patch(':threadId/issue')
  async updateIssue(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @Body(UpdateThreadIssueBodySchema) body: UpdateThreadIssueBody,
    @SessionPrincipal() principal: Principal,
  ): Promise<ThreadSummary> {
    return this.updateThreadIssue.execute({ orgId, threadId, body, principal });
  }
}
