import { Inject, Injectable, Logger } from '@harnesys/brix';
import { type AcceptedRunResponse, type WorkspaceRef } from '@harnesys/contracts';
import { CancelRunUseCase } from '../../application/threads/cancel-run.use-case.ts';
import { CreateThreadUseCase } from '../../application/threads/create-thread.use-case.ts';
import { userRunStart } from '../../application/threads/run-attribution.ts';
import { SendThreadRunUseCase } from '../../application/threads/send-thread-run.use-case.ts';
import { StreamRunEventsUseCase } from '../../application/threads/stream-run-events.use-case.ts';
import { AgentSemanticStorePort } from '../../domain/agent/agent-memory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type { EvalStreamEvent } from '../../domain/eval/eval-events.ts';
import type { EvalMemoryFact } from '../../domain/eval/eval-grader.port.ts';
import { EVAL_MAX_TITLE_CHARS } from '../../domain/eval/eval-policy.ts';
import type {
  EvalRunnerHandle,
  EvalRunnerStartRequest,
} from '../../domain/eval/eval-runner.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { ThreadNotFoundException } from '../../domain/thread/thread.error.ts';
import {
  type AcceptedResult,
  AgentRunControl,
  cancelReasonText,
  createLinkageChannel,
  failedResult,
  hasAgentAccess,
  type LinkageChannel,
  messageOf,
  type SentRunResult,
  type ThreadPrepResult,
} from './harness-agent-run-control.ts';
import { streamAgentRunEvents } from './harness-agent-run-stream.ts';
import {
  type AgentThreadPreparedResult,
  type AgentTurnHooks,
  type AgentTurnStartResult,
  runAgentTurns,
} from './harness-agent-run-turns.ts';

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
    private readonly executor: LocalExecutorPort,
    private readonly agents: AgentRegistryPort,
    private readonly semantic: AgentSemanticStorePort,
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
    const hooks: AgentTurnHooks = {
      prepareThread: (item, target, channel) => this.prepareThread(item, target, channel),
      startTurn: (item, target, channel, threadId, agentId, text) =>
        this.startTurn(item, target, channel, threadId, agentId, text),
      streamEvents: (item, target, threadId, initialRunId, channel, seenRunIds) =>
        this.streamMappedEvents(item, target, threadId, initialRunId, channel, seenRunIds),
      captureMemory: (item, agentId, threadId, turn) =>
        this.captureMemorySnapshot(item, agentId, threadId, turn),
    };
    try {
      yield* runAgentTurns(hooks, request, control, linkage);
    } finally {
      control.markFinished();
      linkage.close();
    }
  }

  private async prepareThread(
    request: EvalRunnerStartRequest,
    control: AgentRunControl,
    linkage: LinkageChannel,
  ): Promise<AgentThreadPreparedResult> {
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
    if (thread.kind !== 'ready') {
      return thread;
    }
    control.setThreadId(thread.threadId);
    linkage.push({ threadId: thread.threadId, threadRunId: null });
    if (control.intent !== null) {
      return { kind: 'stopped' };
    }
    return { kind: 'ready', threadId: thread.threadId, agentId };
  }

  private async startTurn(
    request: EvalRunnerStartRequest,
    control: AgentRunControl,
    linkage: LinkageChannel,
    threadId: string,
    agentId: string,
    text: string,
  ): Promise<AgentTurnStartResult> {
    const sent = await this.sendEvalRun(request, threadId, agentId, text);
    if (sent.kind === 'failed') {
      return sent;
    }
    const accepted = await this.acceptRunResponse(
      request,
      control,
      linkage,
      threadId,
      sent.response,
    );
    if (accepted.kind !== 'ready') {
      return accepted;
    }
    if (control.intent !== null) {
      await control.flushCancel();
      return { kind: 'stopped' };
    }
    return accepted;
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
    text: string,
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
          text,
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
    control.beginRun(response.runId);
    return { kind: 'ready', runId: response.runId };
  }

  private async *streamMappedEvents(
    request: EvalRunnerStartRequest,
    control: AgentRunControl,
    threadId: string,
    initialRunId: string,
    linkage: LinkageChannel,
    seenRunIds: Set<string>,
  ): AsyncGenerator<EvalStreamEvent> {
    yield* streamAgentRunEvents({
      request,
      control,
      threadId,
      initialRunId,
      linkage,
      seenRunIds,
      streamRunEvents: this.streamRunEvents,
      executor: this.executor,
    });
  }

  private async captureMemorySnapshot(
    request: EvalRunnerStartRequest,
    agentId: string,
    threadId: string,
    turn: { afterTurn: number; final: boolean },
  ): Promise<readonly EvalStreamEvent[]> {
    try {
      const agent = await this.agents.findById(request.orgId, agentId);
      if (agent === undefined) {
        throw new Error(`agent_not_found: ${agentId}`);
      }
      const records = await this.semantic.list(
        {
          orgId: request.orgId,
          agentName: agent.name,
          ...(threadId.length === 0 ? {} : { threadId }),
        },
        {},
      );
      const facts: EvalMemoryFact[] = records
        .filter((record) => record.scope === 'long' || record.scope === 'session')
        .map((record) => ({
          text: record.text,
          scope: record.scope,
          ...(record.key === undefined || record.key.length === 0 ? {} : { key: record.key }),
        }));
      const capturedAt = new Date().toISOString();
      const snapshot = {
        type: 'memory.snapshot' as const,
        capturedAt,
        facts,
      };
      const events: EvalStreamEvent[] = [{ ...snapshot, afterTurn: turn.afterTurn }];
      if (turn.final) {
        events.push(snapshot);
      }
      return events;
    } catch (error) {
      this.logger.warn(
        { orgId: request.orgId, agentId, error: messageOf(error) },
        'eval memory snapshot failed',
      );
      return [
        {
          type: 'run.notice',
          code: 'memory_snapshot_failed',
          message: `memory snapshot failed: ${messageOf(error)}`,
        },
      ];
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
