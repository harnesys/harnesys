import { Inject, Injectable, Logger } from '@harnesys/brix';
import {
  type AcceptedRunResponse,
  isTerminalEvalStreamEvent,
  type WorkspaceRef,
} from '@harnesys/contracts';
import { CancelRunUseCase } from '../../application/threads/cancel-run.use-case.ts';
import { CreateThreadUseCase } from '../../application/threads/create-thread.use-case.ts';
import { userRunStart } from '../../application/threads/run-attribution.ts';
import { SendThreadRunUseCase } from '../../application/threads/send-thread-run.use-case.ts';
import { StreamRunEventsUseCase } from '../../application/threads/stream-run-events.use-case.ts';
import type { EvalStreamEvent } from '../../domain/eval/eval-events.ts';
import { EVAL_MAX_TITLE_CHARS } from '../../domain/eval/eval-policy.ts';
import type {
  EvalRunnerHandle,
  EvalRunnerStartRequest,
} from '../../domain/eval/eval-runner.port.ts';
import { ThreadNotFoundException } from '../../domain/thread/thread.error.ts';
import { AgentSessionEventMapper } from './harness-agent-event-mapper.ts';
import {
  type AcceptedResult,
  type AgentPrepResult,
  AgentRunControl,
  cancelReasonText,
  createLinkageChannel,
  failedResult,
  hasAgentAccess,
  type LinkageChannel,
  messageOf,
  runFailed,
  type SentRunResult,
  type ThreadPrepResult,
} from './harness-agent-run-control.ts';

function evalThreadTitle(request: EvalRunnerStartRequest): string {
  const base = request.benchTitle.trim() || 'Bench';
  if (request.variantId === undefined) {
    return `Eval: ${base}`.slice(0, EVAL_MAX_TITLE_CHARS);
  }
  const label = request.label.trim();
  const title = label.length > 0 ? `Eval: ${base} (${label})` : `Eval: ${base}`;
  return title.slice(0, EVAL_MAX_TITLE_CHARS);
}

@Injectable()
export class HarnessAgentRunner {
  private readonly logger: Logger;

  constructor(
    private readonly createThread: CreateThreadUseCase,
    private readonly sendThreadRun: SendThreadRunUseCase,
    private readonly streamRunEvents: StreamRunEventsUseCase,
    private readonly cancelRun: CancelRunUseCase,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('eval-agent-runner');
  }

  start(request: EvalRunnerStartRequest): Promise<EvalRunnerHandle> {
    const linkage = createLinkageChannel();
    const tracker = { started: false };
    const control = new AgentRunControl((target, reason) =>
      this.cancelQueuedRun(request, target.threadId, target.runId, cancelReasonText(reason)),
    );
    return Promise.resolve({
      events: this.runEvents(request, control, tracker, linkage),
      linkage: linkage.linkage,
      cancel: async (reason) => {
        await control.cancel(reason);
        if (!tracker.started) {
          linkage.push(null);
          linkage.close();
        }
      },
    });
  }

  private async *runEvents(
    request: EvalRunnerStartRequest,
    control: AgentRunControl,
    tracker: { started: boolean },
    linkage: LinkageChannel,
  ): AsyncGenerator<EvalStreamEvent> {
    tracker.started = true;
    try {
      const prepared = await this.prepareRun(request, control, linkage);
      if (prepared.kind === 'failed') {
        yield prepared.event;
        return;
      }
      if (prepared.kind === 'stopped') {
        return;
      }
      yield* this.streamMappedEvents(request, control, prepared.threadId, prepared.runId);
    } finally {
      control.markFinished();
      linkage.close();
    }
  }

  private async prepareRun(
    request: EvalRunnerStartRequest,
    control: AgentRunControl,
    linkage: LinkageChannel,
  ): Promise<AgentPrepResult> {
    if (!hasAgentAccess(request)) {
      return failedResult('agent_failed', 'desk.write required');
    }
    if (request.target.kind !== 'agent') {
      return failedResult('agent_failed', 'agent participant target required');
    }
    if (control.intent !== null) {
      return { kind: 'stopped' };
    }
    const agentId = request.target.agentId;
    const thread = await this.createEvalThread(request, agentId);
    if (thread.kind === 'failed') {
      return thread;
    }
    control.setThreadId(thread.threadId);
    linkage.push({ threadId: thread.threadId, threadRunId: null });
    if (control.intent !== null) {
      return { kind: 'stopped' };
    }
    const sent = await this.sendEvalRun(request, thread.threadId, agentId);
    if (sent.kind === 'failed') {
      return sent;
    }
    const accepted = await this.acceptRunResponse(
      request,
      control,
      linkage,
      thread.threadId,
      sent.response,
    );
    if (accepted.kind !== 'ready') {
      return accepted;
    }
    if (control.intent !== null) {
      await control.flushCancel();
      return { kind: 'stopped' };
    }
    return { kind: 'ready', threadId: thread.threadId, runId: accepted.runId };
  }

  private async createEvalThread(
    request: EvalRunnerStartRequest,
    agentId: string,
  ): Promise<ThreadPrepResult> {
    try {
      const benchTitle = request.benchTitle.trim();
      const thread = await this.createThread.execute({
        orgId: request.orgId,
        principal: request.principal,
        body: {
          agentId,
          kind: 'chat',
          title: evalThreadTitle(request),
          origin: 'eval',
          evalBenchId: request.benchId,
          ...(benchTitle.length === 0 ? {} : { evalBenchTitle: benchTitle }),
        },
      });
      return { kind: 'ready', threadId: thread.id };
    } catch (error) {
      return failedResult('agent_failed', messageOf(error));
    }
  }

  private async sendEvalRun(
    request: EvalRunnerStartRequest,
    threadId: string,
    agentId: string,
  ): Promise<SentRunResult> {
    try {
      const workspaceRef: WorkspaceRef | undefined =
        request.workspaceDir === undefined
          ? undefined
          : { kind: 'folder', path: request.workspaceDir };
      const response = await this.sendThreadRun.execute({
        orgId: request.orgId,
        threadId,
        body: {
          text: request.prompt,
          agentId,
          ...(workspaceRef === undefined ? {} : { workspaceRef }),
        },
        principal: request.principal,
        attribution: userRunStart(request.principal),
        workspacePrimaryAllows: true,
      });
      return { kind: 'ready', response };
    } catch (error) {
      return failedResult('agent_failed', messageOf(error));
    }
  }

  private async acceptRunResponse(
    request: EvalRunnerStartRequest,
    control: AgentRunControl,
    linkage: LinkageChannel,
    threadId: string,
    response: AcceptedRunResponse,
  ): Promise<AcceptedResult> {
    if (response.status === 'stored') {
      return failedResult(
        'eval_no_responder',
        `thread request stored without run: ${response.reason}`,
      );
    }
    linkage.push({ threadId, threadRunId: response.runId });
    if (response.status === 'failed') {
      return failedResult('agent_failed', 'thread run was rejected (status failed)');
    }
    if (response.status === 'waiting') {
      await this.cancelQueuedRun(request, threadId, response.runId, 'eval waiting placement');
      const suffix =
        response.waitingForProfileId !== undefined ? ` (${response.waitingForProfileId})` : '';
      return failedResult(
        'agent_waiting_placement',
        `thread run is waiting for placement${suffix}`,
      );
    }
    control.setRunId(response.runId);
    return { kind: 'ready', runId: response.runId };
  }

  private async *streamMappedEvents(
    request: EvalRunnerStartRequest,
    control: AgentRunControl,
    threadId: string,
    runId: string,
  ): AsyncGenerator<EvalStreamEvent> {
    let terminalSeen = false;
    const mapper = new AgentSessionEventMapper();
    try {
      const stream = await this.streamRunEvents.execute({
        orgId: request.orgId,
        threadId,
        runId,
        fromSeq: 0,
        principal: request.principal,
      });
      for await (const sessionEvent of stream) {
        for (const event of mapper.map(sessionEvent)) {
          const terminal = isTerminalEvalStreamEvent(event);
          if (terminal) {
            terminalSeen = true;
            control.markTerminal();
          }
          yield event;
          if (terminal) {
            break;
          }
        }
        if (terminalSeen) {
          break;
        }
      }
    } catch (error) {
      yield runFailed('agent_failed', messageOf(error));
      terminalSeen = true;
      control.markTerminal();
    }
    if (!terminalSeen && control.intent === null) {
      yield runFailed('runner_no_terminal', 'run stream ended without terminal event');
    }
  }

  private async cancelQueuedRun(
    request: EvalRunnerStartRequest,
    threadId: string,
    runId: string,
    reason: string,
  ): Promise<void> {
    try {
      await this.cancelRun.execute({
        orgId: request.orgId,
        threadId,
        runId,
        principal: request.principal,
        reason,
      });
    } catch (error) {
      if (!(error instanceof ThreadNotFoundException)) {
        this.logger.warn(
          { orgId: request.orgId, runId, error: messageOf(error) },
          'eval agent run cancel failed',
        );
      }
    }
  }
}
