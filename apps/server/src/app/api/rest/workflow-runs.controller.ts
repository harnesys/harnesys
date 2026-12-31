import {
  Body,
  type BrixContext,
  Controller,
  Ctx,
  Delete,
  Get,
  HttpCode,
  Inject,
  Logger,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@harnesys/brix';
import type {
  ControlWorkflowRunBody,
  ControlWorkflowRunResponse,
  CreateWorkflowAmendmentBody,
  CreateWorkflowAmendmentResponse,
  GetWorkflowAgentStepExecutionResponse,
  GetWorkflowLlmStepExecutionResponse,
  GetWorkflowRunResponse,
  ListWorkflowAmendmentsResponse,
  ListWorkflowRunsQuery,
  ListWorkflowRunsResponse,
  RetryWorkflowRunBody,
  RetryWorkflowRunResponse,
  RetryWorkflowStepBody,
  RetryWorkflowStepResponse,
  SaveAmendmentAsVersionBody,
  SaveAmendmentAsVersionResponse,
  StartWorkflowRunBody,
  StartWorkflowRunResponse,
  WorkflowRunEventsQuery,
} from '@harnesys/contracts';
import {
  ControlWorkflowRunBodySchema,
  CreateWorkflowAmendmentBodySchema,
  ListWorkflowRunsQuerySchema,
  RetryWorkflowRunBodySchema,
  RetryWorkflowStepBodySchema,
  SaveAmendmentAsVersionBodySchema,
  StartWorkflowRunBodySchema,
  WorkflowRunEventsQuerySchema,
} from '@harnesys/contracts';
import { CreateWorkflowAmendmentUseCase } from '../../application/workflows/amendments/create-workflow-amendment.use-case.ts';
import { ListWorkflowAmendmentsUseCase } from '../../application/workflows/amendments/list-workflow-amendments.use-case.ts';
import { SaveAmendmentAsVersionUseCase } from '../../application/workflows/amendments/save-amendment-as-version.use-case.ts';
import { ControlWorkflowRunUseCase } from '../../application/workflows/control/control-workflow-run.use-case.ts';
import { PermanentlyDeleteWorkflowRunUseCase } from '../../application/workflows/control/permanently-delete-workflow-run.use-case.ts';
import { RetryWorkflowRunUseCase } from '../../application/workflows/control/retry-workflow-run.use-case.ts';
import { RetryWorkflowStepUseCase } from '../../application/workflows/control/retry-workflow-step.use-case.ts';
import { SetWorkflowRunArchiveUseCase } from '../../application/workflows/control/set-workflow-run-archive.use-case.ts';
import { GetWorkflowAgentStepExecutionUseCase } from '../../application/workflows/runs/get-workflow-agent-step-execution.use-case.ts';
import { GetWorkflowLlmStepExecutionUseCase } from '../../application/workflows/runs/get-workflow-llm-step-execution.use-case.ts';
import { GetWorkflowRunUseCase } from '../../application/workflows/runs/get-workflow-run.use-case.ts';
import { ListWorkflowRunsUseCase } from '../../application/workflows/runs/list-workflow-runs.use-case.ts';
import { StartWorkflowRunUseCase } from '../../application/workflows/runs/start-workflow-run.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { WorkflowEventRepositoryPort } from '../../domain/workflow/run/workflow-event-repository.port.ts';
import { WorkflowHumanTaskRepositoryPort } from '../../domain/workflow/run/workflow-human-task-repository.port.ts';
import {
  WorkflowRunNotFoundException,
  WorkflowRunValidationException,
} from '../../domain/workflow/run/workflow-run.errors.ts';
import { WorkflowRunRepositoryPort } from '../../domain/workflow/run/workflow-run-repository.port.ts';
import { WorkflowRuntimeEventsPort } from '../../domain/workflow/run/workflow-runtime-events.port.ts';
import { WorkflowStepRepositoryPort } from '../../domain/workflow/run/workflow-step-repository.port.ts';
import { DeskReadGuard, DeskWriteGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';
import { streamWorkflowRunSse } from './workflow-run-sse.ts';

function decodePathParam(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function parseAttemptParam(value: string): number {
  if (!/^[1-9]\d*$/.test(value)) {
    throw new WorkflowRunValidationException('workflow step attempt must be a positive integer', {
      attempt: value,
    });
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new WorkflowRunValidationException('workflow step attempt must be a positive integer', {
      attempt: value,
    });
  }
  return parsed;
}

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/workflow-runs')
export class WorkflowRunsController {
  private readonly logger: Logger;

  constructor(
    private readonly startRun: StartWorkflowRunUseCase,
    private readonly listRuns: ListWorkflowRunsUseCase,
    private readonly getRun: GetWorkflowRunUseCase,
    private readonly getAgentStepExecution: GetWorkflowAgentStepExecutionUseCase,
    private readonly getLlmStepExecution: GetWorkflowLlmStepExecutionUseCase,
    private readonly controlRun: ControlWorkflowRunUseCase,
    private readonly setRunArchive: SetWorkflowRunArchiveUseCase,
    private readonly permanentlyDeleteRun: PermanentlyDeleteWorkflowRunUseCase,
    private readonly retryRun: RetryWorkflowRunUseCase,
    private readonly retryStep: RetryWorkflowStepUseCase,
    private readonly createAmendment: CreateWorkflowAmendmentUseCase,
    private readonly listAmendments: ListWorkflowAmendmentsUseCase,
    private readonly saveAmendmentAsVersion: SaveAmendmentAsVersionUseCase,
    private readonly runs: WorkflowRunRepositoryPort,
    private readonly steps: WorkflowStepRepositoryPort,
    private readonly humanTasks: WorkflowHumanTaskRepositoryPort,
    private readonly eventStore: WorkflowEventRepositoryPort,
    private readonly runtimeEvents: WorkflowRuntimeEventsPort,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('workflow-runs-controller');
  }

  @Post()
  @HttpCode(201)
  @UseGuards(DeskWriteGuard)
  start(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
    @Body(StartWorkflowRunBodySchema) body: StartWorkflowRunBody,
  ): Promise<StartWorkflowRunResponse> {
    return this.startRun.execute({ orgId, body, principal });
  }

  @Get()
  list(
    @Param('orgId') orgId: string,
    @Query(ListWorkflowRunsQuerySchema) query: ListWorkflowRunsQuery,
  ): Promise<ListWorkflowRunsResponse> {
    return this.listRuns.execute({ orgId, query });
  }

  @Get(':runId')
  get(
    @Param('orgId') orgId: string,
    @Param('runId') runId: string,
  ): Promise<GetWorkflowRunResponse> {
    return this.getRun.execute({ orgId, runId });
  }

  @Get(':runId/events')
  async eventsStream(
    @Param('orgId') orgId: string,
    @Param('runId') runId: string,
    @Query(WorkflowRunEventsQuerySchema) query: WorkflowRunEventsQuery,
    @Ctx() ctx: BrixContext,
  ): Promise<Response> {
    const run = await this.runs.find(orgId, runId);
    if (run === undefined) {
      throw new WorkflowRunNotFoundException(runId);
    }
    return streamWorkflowRunSse({
      orgId,
      runId,
      ...(query.fromSeq === undefined ? {} : { fromSeq: query.fromSeq }),
      follow: query.follow !== 'false',
      runs: this.runs,
      steps: this.steps,
      humanTasks: this.humanTasks,
      events: this.eventStore,
      runtimeEvents: this.runtimeEvents,
      log: this.logger,
      ...(ctx.req.header('Last-Event-ID') === undefined
        ? {}
        : { lastEventId: ctx.req.header('Last-Event-ID') as string }),
    });
  }

  @Post(':runId/control')
  @HttpCode(200)
  @UseGuards(DeskWriteGuard)
  control(
    @Param('orgId') orgId: string,
    @Param('runId') runId: string,
    @SessionPrincipal() principal: Principal,
    @Body(ControlWorkflowRunBodySchema) body: ControlWorkflowRunBody,
  ): Promise<ControlWorkflowRunResponse> {
    return this.controlRun.execute({ orgId, runId, body, principal });
  }

  @Patch(':runId/archive')
  @HttpCode(200)
  @UseGuards(DeskWriteGuard)
  archive(
    @Param('orgId') orgId: string,
    @Param('runId') runId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<ControlWorkflowRunResponse> {
    return this.setRunArchive.execute({ orgId, runId, archived: true, principal });
  }

  @Patch(':runId/unarchive')
  @HttpCode(200)
  @UseGuards(DeskWriteGuard)
  unarchive(
    @Param('orgId') orgId: string,
    @Param('runId') runId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<ControlWorkflowRunResponse> {
    return this.setRunArchive.execute({ orgId, runId, archived: false, principal });
  }

  @Delete(':runId/permanent')
  @HttpCode(204)
  @UseGuards(DeskWriteGuard)
  async permanentRemove(
    @Param('orgId') orgId: string,
    @Param('runId') runId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<void> {
    await this.permanentlyDeleteRun.execute({ orgId, runId, principal });
  }

  @Post(':runId/retry')
  @HttpCode(200)
  @UseGuards(DeskWriteGuard)
  retry(
    @Param('orgId') orgId: string,
    @Param('runId') runId: string,
    @SessionPrincipal() principal: Principal,
    @Body(RetryWorkflowRunBodySchema) body: RetryWorkflowRunBody,
  ): Promise<RetryWorkflowRunResponse> {
    return this.retryRun.execute({ orgId, runId, body, principal });
  }

  @Post(':runId/steps/:pathKey/retry')
  @HttpCode(200)
  @UseGuards(DeskWriteGuard)
  retryStepPath(
    @Param('orgId') orgId: string,
    @Param('runId') runId: string,
    @Param('pathKey') pathKey: string,
    @SessionPrincipal() principal: Principal,
    @Body(RetryWorkflowStepBodySchema) body: RetryWorkflowStepBody,
  ): Promise<RetryWorkflowStepResponse> {
    return this.retryStep.execute({
      orgId,
      runId,
      pathKey: decodePathParam(pathKey),
      body,
      principal,
    });
  }

  @Get(':runId/steps/:pathKey/attempts/:attempt/execution')
  async getAgentStepExecutionRoute(
    @Param('orgId') orgId: string,
    @Param('runId') runId: string,
    @Param('pathKey') pathKey: string,
    @Param('attempt') attempt: string,
  ): Promise<GetWorkflowAgentStepExecutionResponse> {
    return await this.getAgentStepExecution.execute({
      orgId,
      runId,
      pathKey: decodePathParam(pathKey),
      attempt: parseAttemptParam(attempt),
    });
  }

  @Get(':runId/steps/:pathKey/attempts/:attempt/llm-execution')
  async getLlmStepExecutionRoute(
    @Param('orgId') orgId: string,
    @Param('runId') runId: string,
    @Param('pathKey') pathKey: string,
    @Param('attempt') attempt: string,
  ): Promise<GetWorkflowLlmStepExecutionResponse> {
    return await this.getLlmStepExecution.execute({
      orgId,
      runId,
      pathKey: decodePathParam(pathKey),
      attempt: parseAttemptParam(attempt),
    });
  }

  @Get(':runId/amendments')
  amendments(
    @Param('orgId') orgId: string,
    @Param('runId') runId: string,
  ): Promise<ListWorkflowAmendmentsResponse> {
    return this.listAmendments.execute({ orgId, runId });
  }

  @Post(':runId/amendments')
  @HttpCode(201)
  @UseGuards(DeskWriteGuard)
  createAmendmentRoute(
    @Param('orgId') orgId: string,
    @Param('runId') runId: string,
    @SessionPrincipal() principal: Principal,
    @Body(CreateWorkflowAmendmentBodySchema) body: CreateWorkflowAmendmentBody,
  ): Promise<CreateWorkflowAmendmentResponse> {
    return this.createAmendment.execute({ orgId, runId, body, principal });
  }

  @Post(':runId/amendments/:amendmentId/save-as-version')
  @HttpCode(200)
  @UseGuards(DeskWriteGuard)
  saveAmendmentAsVersionRoute(
    @Param('orgId') orgId: string,
    @Param('runId') runId: string,
    @Param('amendmentId') amendmentId: string,
    @SessionPrincipal() principal: Principal,
    @Body(SaveAmendmentAsVersionBodySchema) body: SaveAmendmentAsVersionBody,
  ): Promise<SaveAmendmentAsVersionResponse> {
    return this.saveAmendmentAsVersion.execute({
      orgId,
      runId,
      amendmentId,
      principal,
      ...(body.changeNote === undefined ? {} : { changeNote: body.changeNote }),
    });
  }
}
