import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Logger,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@harnesys/brix';
import type {
  AcceptedRunResponse,
  AddThreadAgentBody,
  CancelRunResponse,
  CreateDirectThreadBody,
  CreateThreadBody,
  DeleteThreadEventResponse,
  ListThreadsResponse,
  RejectRunBody,
  RespondRunBody,
  RespondRunResponse,
  RetryRunResponse,
  SendThreadRunBody,
  StreamRunEventsQuery,
  ThreadPublic,
  ThreadSummary,
  UpdateThreadBindingBody,
  UpdateThreadMetaBody,
  UpdateThreadPolicyBody,
} from '@harnesys/contracts';
import {
  AddThreadAgentBodySchema,
  CreateDirectThreadBodySchema,
  CreateThreadBodySchema,
  RejectRunBodySchema,
  RespondRunBodySchema,
  SendThreadRunBodySchema,
  StreamRunEventsQuerySchema,
  UpdateThreadBindingBodySchema,
  UpdateThreadMetaBodySchema,
  UpdateThreadPolicyBodySchema,
} from '@harnesys/contracts';
import type { ThreadPlanRecord } from '@harnesys/studio-shared';
import { AddThreadAgentUseCase } from '../../application/threads/add-thread-agent.use-case.ts';
import { CancelRunUseCase } from '../../application/threads/cancel-run.use-case.ts';
import { CreateDirectThreadUseCase } from '../../application/threads/create-direct-thread.use-case.ts';
import { CreateThreadUseCase } from '../../application/threads/create-thread.use-case.ts';
import { DeleteThreadUseCase } from '../../application/threads/delete-thread.use-case.ts';
import { DeleteThreadEventUseCase } from '../../application/threads/delete-thread-event.use-case.ts';
import { DeleteThreadPlanUseCase } from '../../application/threads/delete-thread-plan.use-case.ts';
import type { GetThreadEventResponse } from '../../application/threads/get-thread-event.use-case.ts';
import { GetThreadEventUseCase } from '../../application/threads/get-thread-event.use-case.ts';
import { GetThreadPlanUseCase } from '../../application/threads/get-thread-plan.use-case.ts';
import type { ThreadWorkspacePath } from '../../application/threads/get-thread-workspace-path.use-case.ts';
import { GetThreadWorkspacePathUseCase } from '../../application/threads/get-thread-workspace-path.use-case.ts';
import { ListThreadsUseCase } from '../../application/threads/list-threads.use-case.ts';
import { MarkThreadReadUseCase } from '../../application/threads/mark-thread-read.use-case.ts';
import { RemoveThreadAgentUseCase } from '../../application/threads/remove-thread-agent.use-case.ts';
import { RespondRunUseCase } from '../../application/threads/respond-run.use-case.ts';
import {
  webRejectRunRequest,
  webRespondRunRequest,
} from '../../application/threads/respond-run-request.ts';
import { RetryRunUseCase } from '../../application/threads/retry-run.use-case.ts';
import { SendThreadRunUseCase } from '../../application/threads/send-thread-run.use-case.ts';
import { StreamRunEventsUseCase } from '../../application/threads/stream-run-events.use-case.ts';
import { UpdateThreadBindingUseCase } from '../../application/threads/update-thread-binding.use-case.ts';
import { UpdateThreadMetaUseCase } from '../../application/threads/update-thread-meta.use-case.ts';
import { UpdateThreadPolicyUseCase } from '../../application/threads/update-thread-policy.use-case.ts';
import { type Principal } from '../../domain/identity/principal.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { DeskReadGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';
import { streamRunSse } from './thread-run-sse.ts';
import {
  type ThreadWorkspacePathQuery,
  ThreadWorkspacePathQuerySchema,
} from './thread-workspace-path-query.schema.ts';
import { sendThreadRunRequest, threadEventRequest } from './threads.controller.requests.ts';

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/threads')
export class ThreadsController {
  constructor(
    private readonly listThreads: ListThreadsUseCase,
    private readonly createThread: CreateThreadUseCase,
    private readonly createDirectThread: CreateDirectThreadUseCase,
    private readonly sendThreadRun: SendThreadRunUseCase,
    private readonly cancelRun: CancelRunUseCase,
    private readonly respondRun: RespondRunUseCase,
    private readonly retryRun: RetryRunUseCase,
    private readonly markThreadRead: MarkThreadReadUseCase,
    private readonly getThreadPlan: GetThreadPlanUseCase,
    private readonly getThreadWorkspacePath: GetThreadWorkspacePathUseCase,
    private readonly getThreadEvent: GetThreadEventUseCase,
    private readonly deleteThreadPlan: DeleteThreadPlanUseCase,
    private readonly streamRunEvents: StreamRunEventsUseCase,
    private readonly deleteThread: DeleteThreadUseCase,
    private readonly deleteThreadEvent: DeleteThreadEventUseCase,
    private readonly updateThreadBinding: UpdateThreadBindingUseCase,
    private readonly updateThreadPolicy: UpdateThreadPolicyUseCase,
    private readonly updateThreadMeta: UpdateThreadMetaUseCase,
    private readonly addThreadAgent: AddThreadAgentUseCase,
    private readonly removeThreadAgent: RemoveThreadAgentUseCase,
    private readonly executor: LocalExecutorPort,
    private readonly logger: Logger,
  ) {}
  @Get()
  list(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<ListThreadsResponse> {
    return this.listThreads.execute({ orgId, principal });
  }
  @Post()
  @HttpCode(201)
  async create(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
    @Body(CreateThreadBodySchema) body: CreateThreadBody,
  ): Promise<ThreadPublic> {
    return this.createThread.execute({ orgId, principal, body });
  }
  @Post('dm')
  @HttpCode(200)
  createDm(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
    @Body(CreateDirectThreadBodySchema) body: CreateDirectThreadBody,
  ): Promise<ThreadPublic> {
    return this.createDirectThread.execute({ orgId, principal, body });
  }

  @Patch(':threadId/policy')
  async updatePolicy(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @SessionPrincipal() principal: Principal,
    @Body(UpdateThreadPolicyBodySchema) body: UpdateThreadPolicyBody,
  ): Promise<ThreadSummary> {
    return this.updateThreadPolicy.execute({ orgId, threadId, body, principal });
  }

  @Patch(':threadId/meta')
  async updateMeta(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @SessionPrincipal() principal: Principal,
    @Body(UpdateThreadMetaBodySchema) body: UpdateThreadMetaBody,
  ): Promise<ThreadSummary> {
    return this.updateThreadMeta.execute({ orgId, threadId, body, principal });
  }

  @Post(':threadId/agents')
  @HttpCode(201)
  async addAgent(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @SessionPrincipal() principal: Principal,
    @Body(AddThreadAgentBodySchema) body: AddThreadAgentBody,
  ): Promise<ThreadSummary> {
    return this.addThreadAgent.execute({ orgId, threadId, body, principal });
  }

  @Delete(':threadId/agents/:agentId')
  @HttpCode(200)
  async removeAgent(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @Param('agentId') agentId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<ThreadSummary> {
    return this.removeThreadAgent.execute({ orgId, threadId, agentId, principal });
  }

  @Patch(':threadId/binding')
  updateBinding(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @SessionPrincipal() principal: Principal,
    @Body(UpdateThreadBindingBodySchema) body: UpdateThreadBindingBody,
  ): Promise<ThreadSummary> {
    return this.updateThreadBinding.execute({ orgId, threadId, body, principal });
  }

  @Get(':threadId/workspace-path')
  workspacePath(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @Query(ThreadWorkspacePathQuerySchema) query: ThreadWorkspacePathQuery,
  ): Promise<ThreadWorkspacePath> {
    return this.getThreadWorkspacePath.execute({ orgId, threadId, hostId: query.hostId });
  }

  @Get(':threadId/plan')
  plan(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<ThreadPlanRecord | null> {
    return this.getThreadPlan.execute({ orgId, threadId, principal });
  }

  @Delete(':threadId/plan')
  @HttpCode(204)
  async deletePlan(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<void> {
    await this.deleteThreadPlan.execute({ orgId, threadId, principal });
  }

  @Delete(':threadId')
  @HttpCode(204)
  async remove(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<void> {
    await this.deleteThread.execute({ orgId, threadId, principal });
  }

  @Get(':threadId/events/:threadSeq')
  event(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @Param('threadSeq') threadSeq: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<GetThreadEventResponse> {
    return threadEventRequest(this.getThreadEvent, orgId, threadId, Number(threadSeq), principal);
  }

  @Delete(':threadId/events/:threadSeq')
  @HttpCode(200)
  removeEvent(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @Param('threadSeq') threadSeq: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<DeleteThreadEventResponse> {
    return this.deleteThreadEvent.execute({
      orgId,
      threadId,
      threadSeq: Number(threadSeq),
      principal,
      ...(principal.kind === 'user' ? { userId: principal.userId } : {}),
    });
  }

  @Post(':threadId/runs')
  @HttpCode(202)
  sendRun(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @SessionPrincipal() principal: Principal,
    @Body(SendThreadRunBodySchema) body: SendThreadRunBody,
  ): Promise<AcceptedRunResponse> {
    return sendThreadRunRequest({ useCase: this.sendThreadRun, orgId, threadId, body, principal });
  }

  @Post(':threadId/send')
  @HttpCode(202)
  sendAlias(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @SessionPrincipal() principal: Principal,
    @Body(SendThreadRunBodySchema) body: SendThreadRunBody,
  ): Promise<AcceptedRunResponse> {
    return this.sendRun(orgId, threadId, principal, body);
  }

  @Post(':threadId/runs/:runId/cancel')
  @HttpCode(200)
  cancel(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @Param('runId') runId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<CancelRunResponse> {
    return this.cancelRun.execute({ orgId, threadId, runId, principal });
  }

  @Post(':threadId/runs/:runId/retry')
  @HttpCode(200)
  retry(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @Param('runId') runId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<RetryRunResponse> {
    return this.retryRun.execute({ orgId, threadId, runId, principal });
  }

  @Post(':threadId/read')
  @HttpCode(200)
  read(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<ThreadPublic> {
    return this.markThreadRead.execute({ orgId, threadId, principal });
  }
  @Post(':threadId/runs/:runId/respond')
  @HttpCode(200)
  respond(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @Param('runId') runId: string,
    @SessionPrincipal() principal: Principal,
    @Body(RespondRunBodySchema) body: RespondRunBody,
  ): Promise<RespondRunResponse> {
    return this.respondRun.execute(
      webRespondRunRequest({ orgId, threadId, runId }, body, principal),
    );
  }
  @Post(':threadId/runs/:runId/reject')
  @HttpCode(200)
  reject(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @Param('runId') runId: string,
    @SessionPrincipal() principal: Principal,
    @Body(RejectRunBodySchema) body: RejectRunBody,
  ): Promise<RespondRunResponse> {
    return this.respondRun.reject(webRejectRunRequest({ orgId, threadId, runId }, body, principal));
  }
  @Get(':threadId/runs/:runId/events')
  async events(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @Param('runId') runId: string,
    @Query(StreamRunEventsQuerySchema) query: StreamRunEventsQuery,
    @SessionPrincipal() principal: Principal,
  ): Promise<Response> {
    const iterable = await this.streamRunEvents.execute({
      orgId,
      threadId,
      runId,
      fromSeq: query.fromSeq,
      principal,
    });
    const lifecycle = await this.executor.lifecycle(orgId);
    return streamRunSse(runId, iterable, lifecycle, this.logger);
  }
}
