import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from '@harnesys/brix';
import type {
  ListWorkflowHumanTasksQuery,
  ListWorkflowHumanTasksResponse,
  RespondWorkflowHumanTaskBody,
  RespondWorkflowHumanTaskResponse,
} from '@harnesys/contracts';
import {
  ListWorkflowHumanTasksQuerySchema,
  RespondWorkflowHumanTaskBodySchema,
} from '@harnesys/contracts';
import { ListWorkflowHumanTasksUseCase } from '../../application/workflows/human/list-workflow-human-tasks.use-case.ts';
import { RespondWorkflowHumanTaskUseCase } from '../../application/workflows/human/respond-workflow-human-task.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { DeskReadGuard, DeskWriteGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/workflow-human-tasks')
export class WorkflowHumanTasksController {
  constructor(
    private readonly listTasks: ListWorkflowHumanTasksUseCase,
    private readonly respondTask: RespondWorkflowHumanTaskUseCase,
  ) {}

  @Get()
  list(
    @Param('orgId') orgId: string,
    @Query(ListWorkflowHumanTasksQuerySchema) query: ListWorkflowHumanTasksQuery,
  ): Promise<ListWorkflowHumanTasksResponse> {
    return this.listTasks.execute({ orgId, query });
  }

  @Post(':taskId/respond')
  @HttpCode(200)
  @UseGuards(DeskWriteGuard)
  respond(
    @Param('orgId') orgId: string,
    @Param('taskId') taskId: string,
    @SessionPrincipal() principal: Principal,
    @Body(RespondWorkflowHumanTaskBodySchema) body: RespondWorkflowHumanTaskBody,
  ): Promise<RespondWorkflowHumanTaskResponse> {
    return this.respondTask.execute({ orgId, taskId, body, principal });
  }
}
