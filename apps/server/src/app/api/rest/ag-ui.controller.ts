import { randomUUID } from 'node:crypto';
import { Body, Controller, Logger, Param, Post, Req, UseGuards } from '@harnesys/brix';
import { extractLastUserText, legacyResumePayload } from '../../application/ag-ui/ag-ui.input.ts';
import { createAgUiMapper } from '../../application/ag-ui/ag-ui.mapper.ts';
import {
  type AgUiEvent,
  type AgUiRunAgentInput,
  AgUiRunAgentInputSchema,
} from '../../application/ag-ui/ag-ui.types.ts';
import { CancelRunUseCase } from '../../application/threads/cancel-run.use-case.ts';
import { CreateThreadUseCase } from '../../application/threads/create-thread.use-case.ts';
import { RespondRunUseCase } from '../../application/threads/respond-run.use-case.ts';
import {
  webRejectRunRequest,
  webRespondRunRequest,
} from '../../application/threads/respond-run-request.ts';
import { userRunStart } from '../../application/threads/run-attribution.ts';
import { SendThreadRunUseCase } from '../../application/threads/send-thread-run.use-case.ts';
import { StreamRunEventsUseCase } from '../../application/threads/stream-run-events.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { ThreadValidationException } from '../../domain/thread/thread.error.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { DeskWriteGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';
import { streamAgUiSse, streamImmediateAgUi } from './ag-ui-sse.ts';

interface CompatRequest {
  req: { raw: Request };
}

interface ResumeAction {
  threadId: string;
  runId: string;
  fromSeq: number;
}

@UseGuards(OrgAccessGuard, DeskWriteGuard)
@Controller('orgs/:orgId/ag-ui')
export class AgUiController {
  constructor(
    private readonly createThread: CreateThreadUseCase,
    private readonly sendThreadRun: SendThreadRunUseCase,
    private readonly streamRunEvents: StreamRunEventsUseCase,
    private readonly cancelRun: CancelRunUseCase,
    private readonly respondRun: RespondRunUseCase,
    private readonly threads: ThreadRepositoryPort,
    private readonly executor: LocalExecutorPort,
    private readonly logger: Logger,
  ) {}

  @Post('agents/:agentId')
  async run(
    @Param('orgId') orgId: string,
    @Param('agentId') agentId: string,
    @SessionPrincipal() principal: Principal,
    @Body(AgUiRunAgentInputSchema) input: AgUiRunAgentInput,
    @Req() request: CompatRequest,
  ): Promise<Response> {
    const agUiRunId = input.runId ?? randomUUID();
    const thread = await this.resolveThread(orgId, agentId, principal, input);
    const resume = await this.prepareResume(orgId, thread.id, principal, input);
    if (resume !== null) {
      return this.streamResume({
        orgId,
        threadId: thread.id,
        agUiRunId,
        principal,
        resume,
        request,
      });
    }
    const text = extractLastUserText(input.messages);
    if (text === null || text.trim().length === 0) {
      const hasResume =
        (input.resume?.length ?? 0) > 0 || legacyResumePayload(input.forwardedProps) !== null;
      throw new ThreadValidationException(
        hasResume
          ? 'AG-UI resume entries did not match an interrupted run on this thread'
          : 'AG-UI RunAgentInput requires a user message with text or a resume entry for an interrupted run',
      );
    }
    const accepted = await this.sendThreadRun.execute({
      orgId,
      threadId: thread.id,
      body: { text, agentId },
      principal,
      attribution: userRunStart(principal),
      trigger: { kind: 'chat', id: thread.id },
    });
    if (accepted.status === 'stored') {
      const mapper = createAgUiMapper({ threadId: thread.id, runId: agUiRunId });
      const events: AgUiEvent[] = mapper.start();
      events.push({
        type: 'CUSTOM',
        name: 'harness.message.stored',
        value: {
          reason: accepted.reason,
          threadId: accepted.threadId,
          threadSeq: accepted.threadSeq,
          ...(accepted.message === undefined ? {} : { message: accepted.message }),
        },
      });
      events.push(...mapper.finishForStatus('completed'));
      return streamImmediateAgUi(events);
    }
    if (accepted.status === 'failed') {
      return this.immediateFailure(thread.id, agUiRunId, 'run could not be started');
    }
    const iterable = await this.streamRunEvents.execute({
      orgId,
      threadId: thread.id,
      runId: accepted.runId,
      principal,
    });
    const lifecycle = await this.executor.lifecycle(orgId);
    const harnessRunId = accepted.runId;
    return streamAgUiSse({
      threadId: thread.id,
      runId: agUiRunId,
      harnessRunId,
      events: iterable,
      lifecycle,
      log: this.logger,
      signal: request.req.raw.signal,
      onClientAbort: () =>
        this.cancelAbortedRun({ orgId, threadId: thread.id, runId: harnessRunId, principal }),
    });
  }

  private async resolveThread(
    orgId: string,
    agentId: string,
    principal: Principal,
    input: AgUiRunAgentInput,
  ): Promise<{ id: string }> {
    if (input.threadId !== undefined) {
      const existing = await this.threads.findById(orgId, input.threadId);
      if (existing !== undefined) {
        return { id: existing.id };
      }
    }
    const created = await this.createThread.execute({
      orgId,
      principal,
      body: { kind: 'chat', agentId },
    });
    return { id: created.id };
  }

  /**
   * Resolves AG-UI interrupt answers against the parked Harnesys run on the
   * thread. AG-UI 1.0 sends `resume` entries; legacy clients send
   * `forwardedProps.command.resume` (or `forwardedProps.resume`). Responses go
   * through RespondRunUseCase, which calls SessionHandle.respond/reject for
   * local sessions and routes WORK_ASK_RESUME for remote workers.
   */
  private async prepareResume(
    orgId: string,
    threadId: string,
    principal: Principal,
    input: AgUiRunAgentInput,
  ): Promise<ResumeAction | null> {
    const entries = input.resume ?? [];
    const legacy = legacyResumePayload(input.forwardedProps);
    if (entries.length === 0 && legacy === null) {
      return null;
    }
    const lifecycle = await this.executor.lifecycle(orgId);
    const rec = await lifecycle.activeByThread(threadId);
    if (rec === null || rec.interruptId === undefined) {
      return null;
    }
    if (rec.status !== 'needs_input' && rec.status !== 'waiting') {
      return null;
    }
    const matching = entries.find((entry) => entry.interruptId === rec.interruptId);
    if (matching === undefined && entries.length > 0) {
      return null;
    }
    const action =
      matching?.status === 'cancelled'
        ? { kind: 'cancel' as const }
        : {
            kind: 'resolve' as const,
            payload: matching !== undefined ? matching.payload : legacy?.payload,
          };
    if (action.kind === 'resolve') {
      await this.respondRun.execute(
        webRespondRunRequest(
          { orgId, threadId, runId: rec.runId },
          { askId: rec.interruptId, payload: action.payload },
          principal,
        ),
      );
    } else {
      await this.respondRun.reject(
        webRejectRunRequest(
          { orgId, threadId, runId: rec.runId },
          { askId: rec.interruptId },
          principal,
        ),
      );
    }
    return { threadId, runId: rec.runId, fromSeq: rec.lastSeq };
  }

  private async streamResume(input: {
    orgId: string;
    threadId: string;
    agUiRunId: string;
    principal: Principal;
    resume: ResumeAction;
    request: CompatRequest;
  }): Promise<Response> {
    const iterable = await this.streamRunEvents.execute({
      orgId: input.orgId,
      threadId: input.threadId,
      runId: input.resume.runId,
      fromSeq: input.resume.fromSeq,
      principal: input.principal,
    });
    const lifecycle = await this.executor.lifecycle(input.orgId);
    return streamAgUiSse({
      threadId: input.threadId,
      runId: input.agUiRunId,
      harnessRunId: input.resume.runId,
      events: iterable,
      lifecycle,
      log: this.logger,
      signal: input.request.req.raw.signal,
      onClientAbort: () =>
        this.cancelAbortedRun({
          orgId: input.orgId,
          threadId: input.threadId,
          runId: input.resume.runId,
          principal: input.principal,
        }),
    });
  }

  private immediateFailure(threadId: string, runId: string, message: string): Response {
    const mapper = createAgUiMapper({ threadId, runId });
    const events: AgUiEvent[] = mapper.start();
    events.push(...mapper.finishForStatus('failed', { message }));
    return streamImmediateAgUi(events);
  }

  private async cancelAbortedRun(input: {
    orgId: string;
    threadId: string;
    runId: string;
    principal: Principal;
  }): Promise<void> {
    const lifecycle = await this.executor.lifecycle(input.orgId);
    const rec = await lifecycle.get(input.runId);
    if (rec === null) {
      return;
    }
    if (
      rec.status === 'completed' ||
      rec.status === 'failed' ||
      rec.status === 'cancelled' ||
      rec.status === 'dead_lettered'
    ) {
      return;
    }
    await this.cancelRun.execute({
      orgId: input.orgId,
      threadId: input.threadId,
      runId: input.runId,
      principal: input.principal,
      reason: 'ag-ui client disconnected',
    });
  }
}
