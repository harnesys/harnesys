import { Body, Controller, Param, Post } from '@harnesys/brix';
import type { RedispatchIssueBody, RedispatchIssueResponse } from '@harnesys/contracts';
import { RedispatchIssueBodySchema } from '@harnesys/contracts';
import { RedispatchIssueUseCase } from '../../application/issues/redispatch-issue.use-case.ts';

@Controller('orgs/:orgId/issues')
export class IssueDispatchController {
  constructor(private readonly redispatchIssue: RedispatchIssueUseCase) {}

  @Post(':issueId/redispatch')
  async redispatch(
    @Param('orgId') orgId: string,
    @Param('issueId') issueId: string,
    @Body(RedispatchIssueBodySchema) body: RedispatchIssueBody,
  ): Promise<RedispatchIssueResponse> {
    return { issue: await this.redispatchIssue.execute({ orgId, issueId, body }) };
  }
}
