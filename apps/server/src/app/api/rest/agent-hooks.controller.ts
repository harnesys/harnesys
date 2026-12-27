import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@harnesys/brix';
import type {
  HookRunListQuery,
  HookRunListResponse,
  HookTestRequest,
  HookTestResponse,
} from '@harnesys/contracts';
import { HookRunListQuerySchema, HookTestRequestSchema } from '@harnesys/contracts';
import { ListHookRunsUseCase } from '../../application/hooks/list-hook-runs.use-case.ts';
import { TestAgentHookUseCase } from '../../application/hooks/test-agent-hook.use-case.ts';
import { DeskReadGuard, DeskWriteGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { AgentManageGuard } from '../guards/org-capability.guard.ts';

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/agents/:agentId')
export class AgentHooksController {
  constructor(
    private readonly listHookRuns: ListHookRunsUseCase,
    private readonly testHook: TestAgentHookUseCase,
  ) {}

  @Get('hook-runs')
  runs(
    @Param('orgId') orgId: string,
    @Param('agentId') agentId: string,
    @Query(HookRunListQuerySchema) query: HookRunListQuery,
  ): Promise<HookRunListResponse> {
    return this.listHookRuns.execute({ orgId, agentId, limit: query.limit });
  }

  @UseGuards(DeskWriteGuard, AgentManageGuard)
  @Post('hooks/test')
  test(
    @Param('orgId') orgId: string,
    @Param('agentId') agentId: string,
    @Body(HookTestRequestSchema) body: HookTestRequest,
  ): Promise<HookTestResponse> {
    return this.testHook.execute({ orgId, agentId, body });
  }
}
