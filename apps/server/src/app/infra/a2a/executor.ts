// biome-ignore-all lint/style/noExcessiveLinesPerFile: self-contained A2A executor, use-case backend and JSON-RPC dispatcher
import { randomUUID } from 'node:crypto';
import { Injectable } from '@harnesys/brix';
import type { AcceptedRunResponse } from '@harnesys/contracts';
import type { SessionEvent } from 'harnesys';
import { GetAgentUseCase } from '../../application/agents/get-agent.use-case.ts';
import { CancelRunUseCase } from '../../application/threads/cancel-run.use-case.ts';
import { CreateThreadUseCase } from '../../application/threads/create-thread.use-case.ts';
import { RespondRunUseCase } from '../../application/threads/respond-run.use-case.ts';
import { webRespondRunRequest } from '../../application/threads/respond-run-request.ts';
import { userRunStart } from '../../application/threads/run-attribution.ts';
import { SendThreadRunUseCase } from '../../application/threads/send-thread-run.use-case.ts';
import { StreamRunEventsUseCase } from '../../application/threads/stream-run-events.use-case.ts';
import { AgentNotFoundException } from '../../domain/agent/agent.error.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import {
  applySessionEventToTask,
  markTaskCanceledByRequest,
  markTaskContinued,
  markTaskFailed,
} from './event-mapper.ts';
import {
  type A2APushDelivery,
  type A2APushSender,
  A2AWebhookSender,
  buildA2APushDelivery,
  buildA2APushPayload,
} from './push-notifier.ts';
import { A2ATaskHub, type A2ATaskSubscription } from './task-hub.ts';
import {
  decodePageToken,
  encodePageToken,
  parseCreatePushConfigParams,
  parseListPushConfigsParams,
  parseListTasksParams,
  parsePushConfigRef,
  parseSubscribeToTaskParams,
  pushConfigNotFoundError,
} from './task-params.ts';
import { type A2ATaskRecord, A2ATaskStore, toA2ATask } from './task-store.ts';
import type { A2ARequestAuth } from './token-verifier.ts';
import {
  A2A_ERROR_CODES,
  type A2AAgentCard,
  type A2AAgentProfile,
  A2AAuthError,
  A2AProtocolError,
  type A2APushNotificationConfig,
  type A2AStreamResponse,
  buildAgentCard,
  canonicalA2AMethod,
  isA2ATaskStreamEnd,
  isA2ATaskTerminal,
  type JsonRpcId,
  type JsonRpcResponse,
  jsonRpcErrorResponse,
  jsonRpcIdOf,
  jsonRpcSuccessResponse,
  parseCancelTaskParams,
  parseGetTaskParams,
  parseJsonRpcRequest,
  parseSendMessageParams,
} from './types.ts';

export const A2A_BACKEND = 'A2A_BACKEND';

export type A2ASendRunResult =
  | { kind: 'run'; runId: string; status: string }
  | { kind: 'stored'; reason: string; message?: string };

export interface A2ABackend {
  getAgent(orgId: string, agentId: string): Promise<A2AAgentProfile>;
  createThread(orgId: string, principal: Principal, agentId: string): Promise<{ id: string }>;
  sendRun(input: {
    orgId: string;
    principal: Principal;
    threadId: string;
    agentId: string;
    taskId: string;
    text: string;
  }): Promise<A2ASendRunResult>;
  answerRun(input: {
    orgId: string;
    principal: Principal;
    threadId: string;
    runId: string;
    taskId: string;
    askId: string;
    payload: unknown;
  }): Promise<{ fromSeq: number }>;
  streamRun(input: {
    orgId: string;
    principal: Principal;
    threadId: string;
    runId: string;
    fromSeq?: number;
  }): Promise<AsyncIterable<SessionEvent>>;
  cancelRun(input: {
    orgId: string;
    principal: Principal;
    threadId: string;
    runId: string;
    reason: string;
  }): Promise<void>;
}

export interface A2AJsonRpcOutcome {
  kind: 'response';
  httpStatus: number;
  response: JsonRpcResponse;
}

export interface A2AJsonRpcStream {
  kind: 'stream';
  id: JsonRpcId;
  events: AsyncIterable<A2AStreamResponse>;
}

export type A2AJsonRpcResult = A2AJsonRpcOutcome | A2AJsonRpcStream;

export interface A2AHandleRpcOptions {
  signal?: AbortSignal;
  rpcUrl?: string;
}

@Injectable()
export class A2AUseCaseBackend implements A2ABackend {
  constructor(
    private readonly createThreadUseCase: CreateThreadUseCase,
    private readonly sendThreadRun: SendThreadRunUseCase,
    private readonly streamRunEvents: StreamRunEventsUseCase,
    private readonly cancelRunUseCase: CancelRunUseCase,
    private readonly getAgentUseCase: GetAgentUseCase,
    private readonly respondRunUseCase: RespondRunUseCase,
    private readonly localExecutor: LocalExecutorPort,
  ) {}

  async getAgent(orgId: string, agentId: string): Promise<A2AAgentProfile> {
    const agent = await this.getAgentUseCase.execute({ orgId, agentId });
    return {
      name: agent.name,
      role: agent.role,
      instructions: agent.instructions,
      skills: [...agent.skills],
    };
  }

  async createThread(
    orgId: string,
    principal: Principal,
    agentId: string,
  ): Promise<{ id: string }> {
    const thread = await this.createThreadUseCase.execute({
      orgId,
      principal,
      body: { agentId },
    });
    return { id: thread.id };
  }

  async sendRun(input: {
    orgId: string;
    principal: Principal;
    threadId: string;
    agentId: string;
    taskId: string;
    text: string;
  }): Promise<A2ASendRunResult> {
    const accepted: AcceptedRunResponse = await this.sendThreadRun.execute({
      orgId: input.orgId,
      threadId: input.threadId,
      principal: input.principal,
      body: { text: input.text, agentId: input.agentId },
      attribution: userRunStart(input.principal),
      trigger: { kind: 'webhook', id: `a2a:${input.taskId}` },
    });
    if (accepted.status === 'stored') {
      return {
        kind: 'stored',
        reason: accepted.reason,
        ...(accepted.message === undefined ? {} : { message: accepted.message }),
      };
    }
    return { kind: 'run', runId: accepted.runId, status: accepted.status };
  }

  async answerRun(input: {
    orgId: string;
    principal: Principal;
    threadId: string;
    runId: string;
    taskId: string;
    askId: string;
    payload: unknown;
  }): Promise<{ fromSeq: number }> {
    const lifecycle = await this.localExecutor.lifecycle(input.orgId);
    const record = await lifecycle.get(input.runId);
    const fromSeq = record?.lastSeq ?? 0;
    await this.respondRunUseCase.execute(
      webRespondRunRequest(
        { orgId: input.orgId, threadId: input.threadId, runId: input.runId },
        { askId: input.askId, payload: input.payload },
        input.principal,
      ),
    );
    return { fromSeq };
  }

  async streamRun(input: {
    orgId: string;
    principal: Principal;
    threadId: string;
    runId: string;
    fromSeq?: number;
  }): Promise<AsyncIterable<SessionEvent>> {
    return this.streamRunEvents.execute({
      orgId: input.orgId,
      threadId: input.threadId,
      runId: input.runId,
      principal: input.principal,
      ...(input.fromSeq === undefined ? {} : { fromSeq: input.fromSeq }),
    });
  }

  async cancelRun(input: {
    orgId: string;
    principal: Principal;
    threadId: string;
    runId: string;
    reason: string;
  }): Promise<void> {
    await this.cancelRunUseCase.execute({
      orgId: input.orgId,
      threadId: input.threadId,
      runId: input.runId,
      principal: input.principal,
      reason: input.reason,
    });
  }
}

function nowIso(): string {
  return new Date().toISOString();
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function answerPayloadOf(text: string): unknown {
  const trimmed = text.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        return parsed;
      }
    } catch {
      // not JSON; fall through to keyword/text mapping
    }
  }
  const keyword = trimmed.toLowerCase();
  if (keyword === 'approve' || keyword === 'allow') {
    return { approved: true };
  }
  if (keyword === 'deny' || keyword === 'reject') {
    return { approved: false };
  }
  return { text };
}

@Injectable()
export class A2AExecutor {
  private readonly hub = new A2ATaskHub();

  constructor(
    private readonly backend: A2ABackend,
    private readonly tasks: A2ATaskStore,
    private readonly pushSender: A2APushSender = new A2AWebhookSender(),
  ) {}

  async getAgentCard(orgId: string, agentId: string, rpcUrl: string): Promise<A2AAgentCard> {
    try {
      const agent = await this.backend.getAgent(orgId, agentId);
      return buildAgentCard({ agent, rpcUrl });
    } catch (error) {
      if (error instanceof AgentNotFoundException) {
        throw new A2AProtocolError({
          code: A2A_ERROR_CODES.invalidParams,
          message: `Agent not found: ${agentId}`,
          reason: 'AGENT_NOT_FOUND',
          httpStatus: 404,
        });
      }
      throw error;
    }
  }

  async handleRpc(
    auth: A2ARequestAuth,
    payload: unknown,
    options: A2AHandleRpcOptions = {},
  ): Promise<A2AJsonRpcResult> {
    const responseId = jsonRpcIdOf(payload);
    try {
      const request = parseJsonRpcRequest(payload);
      const id = request.id ?? null;
      const method = canonicalA2AMethod(request.method);
      if (method === null) {
        throw new A2AProtocolError({
          code: A2A_ERROR_CODES.methodNotFound,
          message: `Method not found: ${request.method}`,
          reason: 'METHOD_NOT_FOUND',
        });
      }
      switch (method) {
        case 'SendMessage':
          return await this.sendMessage(auth, id, request.params);
        case 'SendStreamingMessage':
          return await this.sendStreamingMessage(auth, id, request.params);
        case 'GetTask': {
          const params = parseGetTaskParams(request.params);
          const task = this.tasks.get(auth.orgId, auth.agentId, params.id);
          if (task === undefined) {
            throw taskNotFound(params.id);
          }
          return okResponse(id, { task: toA2ATask(task, params.historyLength) });
        }
        case 'ListTasks':
          return this.listTasks(auth, id, request.params);
        case 'CancelTask':
          return await this.cancelTask(auth, id, request.params);
        case 'SubscribeToTask':
          return this.subscribeToTask(auth, id, request.params, options.signal);
        case 'CreateTaskPushNotificationConfig':
          return this.createPushConfig(auth, id, request.params);
        case 'GetTaskPushNotificationConfig':
          return this.getPushConfig(auth, id, request.params);
        case 'ListTaskPushNotificationConfigs':
          return this.listPushConfigs(auth, id, request.params);
        case 'DeleteTaskPushNotificationConfig':
          return this.deletePushConfig(auth, id, request.params);
        case 'GetExtendedAgentCard':
          return await this.getExtendedAgentCard(auth, id, options.rpcUrl);
      }
    } catch (error) {
      if (error instanceof A2AProtocolError) {
        return {
          kind: 'response',
          httpStatus: error.httpStatus,
          response: jsonRpcErrorResponse({
            id: responseId,
            code: error.code,
            message: error.message,
            reason: error.reason,
            ...(error.metadata === undefined ? {} : { metadata: error.metadata }),
          }),
        };
      }
      if (error instanceof A2AAuthError) {
        return {
          kind: 'response',
          httpStatus: error.status,
          response: jsonRpcErrorResponse({
            id: responseId,
            code: A2A_ERROR_CODES.internalError,
            message: error.message,
            reason: error.code,
          }),
        };
      }
      return {
        kind: 'response',
        httpStatus: 200,
        response: jsonRpcErrorResponse({
          id: responseId,
          code: A2A_ERROR_CODES.internalError,
          message: 'Internal error',
          reason: 'INTERNAL_ERROR',
        }),
      };
    }
  }

  private async getExtendedAgentCard(
    auth: A2ARequestAuth,
    id: JsonRpcId,
    rpcUrl: string | undefined,
  ): Promise<A2AJsonRpcOutcome> {
    const url =
      rpcUrl ??
      `https://harnesys.invalid/api/a2a/${encodeURIComponent(auth.orgId)}/agents/${encodeURIComponent(auth.agentId)}`;
    const card = await this.getAgentCard(auth.orgId, auth.agentId, url);
    return okResponse(id, card);
  }

  private listTasks(auth: A2ARequestAuth, id: JsonRpcId, rawParams: unknown): A2AJsonRpcOutcome {
    const params = parseListTasksParams(rawParams);
    const offset = decodePageToken(params.pageToken);
    let records = this.tasks.list(auth.orgId, auth.agentId);
    if (params.contextId !== undefined) {
      records = records.filter((record) => record.contextId === params.contextId);
    }
    if (params.state !== undefined) {
      records = records.filter((record) => record.state === params.state);
    }
    records = [...records].sort((left, right) => {
      const byTime = left.createdAt.localeCompare(right.createdAt);
      return byTime !== 0 ? byTime : left.id.localeCompare(right.id);
    });
    const totalSize = records.length;
    const page = records.slice(offset, offset + params.pageSize);
    const nextOffset = offset + page.length;
    const nextPageToken = nextOffset < totalSize ? encodePageToken(nextOffset) : undefined;
    const tasks = page.map((record) =>
      toA2ATask(record, params.historyLength, { includeArtifacts: params.includeArtifacts }),
    );
    return okResponse(id, {
      tasks,
      ...(nextPageToken === undefined ? {} : { nextPageToken }),
      pageSize: params.pageSize,
      totalSize,
    });
  }

  private subscribeToTask(
    auth: A2ARequestAuth,
    id: JsonRpcId,
    rawParams: unknown,
    signal: AbortSignal | undefined,
  ): A2AJsonRpcStream {
    const params = parseSubscribeToTaskParams(rawParams);
    const task = this.tasks.get(auth.orgId, auth.agentId, params.id);
    if (task === undefined) {
      throw taskNotFound(params.id);
    }
    return {
      kind: 'stream',
      id,
      events: this.subscribeTaskEvents(task, params.historyLength, signal),
    };
  }

  private async *subscribeTaskEvents(
    task: A2ATaskRecord,
    historyLength: number | undefined,
    signal: AbortSignal | undefined,
  ): AsyncGenerator<A2AStreamResponse> {
    if (signal?.aborted === true) {
      return;
    }
    const subscription: A2ATaskSubscription | null = isA2ATaskStreamEnd(task.state)
      ? null
      : this.hub.subscribe(task.id);
    try {
      yield { task: toA2ATask(task, historyLength) };
      if (subscription === null) {
        return;
      }
      while (true) {
        const item = await subscription.next(signal);
        if (item === null) {
          return;
        }
        yield item;
        if ('statusUpdate' in item && isA2ATaskStreamEnd(item.statusUpdate.status.state)) {
          return;
        }
      }
    } finally {
      if (subscription !== null) {
        this.hub.unsubscribe(task.id, subscription);
      }
    }
  }

  private async sendMessage(
    auth: A2ARequestAuth,
    id: JsonRpcId,
    params: unknown,
  ): Promise<A2AJsonRpcOutcome> {
    const parsed = parseSendMessageParams(params);
    const started = await this.startTask(auth, parsed);
    const historyLength = parsed.configuration?.historyLength;
    if (parsed.configuration?.returnImmediately === true) {
      this.consumeInBackground(started.task, started.stream);
      return okResponse(id, {
        task: toA2ATask(started.task, historyLength),
      });
    }
    for await (const _event of this.pump(started.task, started.stream)) {
      // Task state is updated in place by the mapper.
    }
    return okResponse(id, {
      task: toA2ATask(started.task, historyLength),
    });
  }

  private async sendStreamingMessage(
    auth: A2ARequestAuth,
    id: JsonRpcId,
    params: unknown,
  ): Promise<A2AJsonRpcStream> {
    const parsed = parseSendMessageParams(params);
    const started = await this.startTask(auth, parsed);
    const historyLength = parsed.configuration?.historyLength;
    return {
      kind: 'stream',
      id,
      events: this.streamEvents(started.task, started.stream, historyLength, started.prelude),
    };
  }

  private async cancelTask(
    auth: A2ARequestAuth,
    id: JsonRpcId,
    params: unknown,
  ): Promise<A2AJsonRpcOutcome> {
    const parsed = parseCancelTaskParams(params);
    const task = this.tasks.get(auth.orgId, auth.agentId, parsed.id);
    if (task === undefined) {
      throw taskNotFound(parsed.id);
    }
    if (isA2ATaskTerminal(task.state)) {
      if (task.state === 'TASK_STATE_CANCELED') {
        return okResponse(id, { task: toA2ATask(task) });
      }
      throw new A2AProtocolError({
        code: A2A_ERROR_CODES.taskNotCancelable,
        message: `Task cannot be canceled in state ${task.state}`,
        reason: 'TASK_NOT_CANCELABLE',
        metadata: { taskId: task.id },
      });
    }
    const reason = 'Task cancelled by A2A request';
    try {
      await this.backend.cancelRun({
        orgId: auth.orgId,
        principal: auth.principal,
        threadId: task.threadId,
        runId: task.runId,
        reason,
      });
    } catch (error) {
      throw new A2AProtocolError({
        code: A2A_ERROR_CODES.internalError,
        message: `Failed to cancel task: ${messageOf(error)}`,
        reason: 'CANCEL_FAILED',
        metadata: { taskId: task.id },
      });
    }
    const events = markTaskCanceledByRequest(task, reason, nowIso());
    this.publishTaskEvents(task, events);
    if (isA2ATaskStreamEnd(task.state)) {
      this.hub.close(task.id);
    }
    return okResponse(id, { task: toA2ATask(task) });
  }

  private async startTask(
    auth: A2ARequestAuth,
    parsed: ReturnType<typeof parseSendMessageParams>,
  ): Promise<{
    task: A2ATaskRecord;
    stream: AsyncIterable<SessionEvent>;
    prelude: A2AStreamResponse[];
  }> {
    const message = parsed.message;
    let targetTask: A2ATaskRecord | undefined;
    if (message.taskId !== undefined) {
      targetTask = this.tasks.get(auth.orgId, auth.agentId, message.taskId);
      if (targetTask === undefined) {
        throw taskNotFound(message.taskId);
      }
      if (message.contextId !== undefined && message.contextId !== targetTask.contextId) {
        throw new A2AProtocolError({
          code: A2A_ERROR_CODES.invalidParams,
          message: 'message.contextId does not match the target task contextId',
          reason: 'INVALID_PARAMS',
        });
      }
    } else if (message.contextId !== undefined) {
      const contextTask = this.tasks.findByContext(auth.orgId, auth.agentId, message.contextId);
      if (contextTask?.state === 'TASK_STATE_INPUT_REQUIRED') {
        targetTask = contextTask;
      }
    }
    if (targetTask !== undefined) {
      return this.continueTask(auth, targetTask, parsed);
    }
    const contextTask =
      message.contextId === undefined
        ? undefined
        : this.tasks.findByContext(auth.orgId, auth.agentId, message.contextId);
    const contextId = contextTask?.contextId ?? message.contextId ?? randomUUID();
    let threadId = contextTask?.threadId;
    if (threadId === undefined) {
      const thread = await this.backend.createThread(auth.orgId, auth.principal, auth.agentId);
      threadId = thread.id;
    }
    const taskId = randomUUID();
    const sent = await this.backend.sendRun({
      orgId: auth.orgId,
      principal: auth.principal,
      threadId,
      agentId: auth.agentId,
      taskId,
      text: parsed.text,
    });
    if (sent.kind === 'stored') {
      throw new A2AProtocolError({
        code: A2A_ERROR_CODES.internalError,
        message: `Message was stored without starting a run (${sent.reason})`,
        reason: 'RUN_NOT_STARTED',
        metadata: { reason: sent.reason, taskId },
      });
    }
    const now = nowIso();
    const task: A2ATaskRecord = {
      id: taskId,
      orgId: auth.orgId,
      agentId: auth.agentId,
      threadId,
      runId: sent.runId,
      contextId,
      state: 'TASK_STATE_SUBMITTED',
      statusMessage: null,
      artifacts: [],
      history: [
        {
          ...message,
          contextId,
          taskId,
          role: 'ROLE_USER',
        },
      ],
      responseText: '',
      pendingAskId: null,
      pushConfigs: [],
      createdAt: now,
      updatedAt: now,
    };
    this.tasks.create(task);
    try {
      const stream = await this.backend.streamRun({
        orgId: auth.orgId,
        principal: auth.principal,
        threadId,
        runId: sent.runId,
      });
      return { task, stream, prelude: [] };
    } catch (error) {
      const events = markTaskFailed(task, messageOf(error), nowIso());
      this.publishTaskEvents(task, events);
      this.hub.close(task.id);
      throw new A2AProtocolError({
        code: A2A_ERROR_CODES.internalError,
        message: `Failed to stream run events: ${messageOf(error)}`,
        reason: 'STREAM_FAILED',
        metadata: { taskId },
      });
    }
  }

  private async continueTask(
    auth: A2ARequestAuth,
    task: A2ATaskRecord,
    parsed: ReturnType<typeof parseSendMessageParams>,
  ): Promise<{
    task: A2ATaskRecord;
    stream: AsyncIterable<SessionEvent>;
    prelude: A2AStreamResponse[];
  }> {
    if (isA2ATaskTerminal(task.state)) {
      throw new A2AProtocolError({
        code: A2A_ERROR_CODES.unsupportedOperation,
        message: `Task cannot accept messages in state ${task.state}`,
        reason: 'TASK_NOT_ACCEPTING_MESSAGES',
        metadata: { taskId: task.id },
      });
    }
    if (task.state !== 'TASK_STATE_INPUT_REQUIRED') {
      throw new A2AProtocolError({
        code: A2A_ERROR_CODES.unsupportedOperation,
        message: `Task cannot accept messages in state ${task.state}; only INPUT_REQUIRED tasks accept answers`,
        reason: 'TASK_NOT_ACCEPTING_MESSAGES',
        metadata: { taskId: task.id },
      });
    }
    const askId = task.pendingAskId;
    if (askId === null) {
      throw new A2AProtocolError({
        code: A2A_ERROR_CODES.unsupportedOperation,
        message: 'Task is waiting for input but has no pending askId to answer',
        reason: 'TASK_CONTINUATION_UNSUPPORTED',
        metadata: { taskId: task.id },
      });
    }
    const payload = answerPayloadOf(parsed.text);
    let fromSeq: number;
    try {
      const answered = await this.backend.answerRun({
        orgId: auth.orgId,
        principal: auth.principal,
        threadId: task.threadId,
        runId: task.runId,
        taskId: task.id,
        askId,
        payload,
      });
      fromSeq = answered.fromSeq;
    } catch (error) {
      throw new A2AProtocolError({
        code: A2A_ERROR_CODES.unsupportedOperation,
        message: `Failed to continue task: ${messageOf(error)}`,
        reason: 'TASK_CONTINUATION_FAILED',
        metadata: { taskId: task.id, askId },
      });
    }
    task.history.push({
      ...parsed.message,
      contextId: task.contextId,
      taskId: task.id,
      role: 'ROLE_USER',
    });
    const prelude = markTaskContinued(task, nowIso());
    this.publishTaskEvents(task, prelude);
    try {
      const stream = await this.backend.streamRun({
        orgId: auth.orgId,
        principal: auth.principal,
        threadId: task.threadId,
        runId: task.runId,
        fromSeq,
      });
      return { task, stream, prelude };
    } catch (error) {
      const events = markTaskFailed(task, messageOf(error), nowIso());
      this.publishTaskEvents(task, events);
      this.hub.close(task.id);
      throw new A2AProtocolError({
        code: A2A_ERROR_CODES.internalError,
        message: `Failed to stream run events: ${messageOf(error)}`,
        reason: 'STREAM_FAILED',
        metadata: { taskId: task.id },
      });
    }
  }

  private createPushConfig(
    auth: A2ARequestAuth,
    id: JsonRpcId,
    rawParams: unknown,
  ): A2AJsonRpcOutcome {
    const parsed = parseCreatePushConfigParams(rawParams);
    const task = this.tasks.get(auth.orgId, auth.agentId, parsed.taskId);
    if (task === undefined) {
      throw taskNotFound(parsed.taskId);
    }
    const saved = this.tasks.upsertPushConfig(auth.orgId, auth.agentId, task.id, parsed.config);
    if (saved === undefined) {
      throw taskNotFound(parsed.taskId);
    }
    return okResponse(id, saved);
  }

  private getPushConfig(
    auth: A2ARequestAuth,
    id: JsonRpcId,
    rawParams: unknown,
  ): A2AJsonRpcOutcome {
    const ref = parsePushConfigRef(rawParams);
    const config = this.resolvePushConfig(auth, ref);
    return okResponse(id, config);
  }

  private listPushConfigs(
    auth: A2ARequestAuth,
    id: JsonRpcId,
    rawParams: unknown,
  ): A2AJsonRpcOutcome {
    const { taskId } = parseListPushConfigsParams(rawParams);
    const configs = this.tasks.listPushConfigs(auth.orgId, auth.agentId, taskId);
    if (configs === undefined) {
      throw taskNotFound(taskId);
    }
    return okResponse(id, configs);
  }

  private deletePushConfig(
    auth: A2ARequestAuth,
    id: JsonRpcId,
    rawParams: unknown,
  ): A2AJsonRpcOutcome {
    const ref = parsePushConfigRef(rawParams);
    const config = this.resolvePushConfig(auth, ref);
    const result = this.tasks.deletePushConfig(auth.orgId, auth.agentId, config.taskId, config.id);
    if (!result.taskFound) {
      throw taskNotFound(config.taskId);
    }
    if (!result.deleted) {
      throw pushConfigNotFoundError(config.taskId, config.id);
    }
    return okResponse(id, null);
  }

  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: resolves canonical and legacy task/config id references
  private resolvePushConfig(
    auth: A2ARequestAuth,
    ref: ReturnType<typeof parsePushConfigRef>,
  ): A2APushNotificationConfig {
    if (ref.taskId !== undefined) {
      const task = this.tasks.get(auth.orgId, auth.agentId, ref.taskId);
      if (task === undefined) {
        throw taskNotFound(ref.taskId);
      }
      const configId =
        ref.configId ?? (ref.id !== undefined && ref.id !== ref.taskId ? ref.id : undefined);
      return this.pickPushConfig(task, configId);
    }
    if (ref.id !== undefined) {
      const task = this.tasks.get(auth.orgId, auth.agentId, ref.id);
      if (task !== undefined) {
        return this.pickPushConfig(task, ref.configId);
      }
    }
    const wantedConfigId = ref.configId ?? ref.id;
    if (wantedConfigId !== undefined) {
      for (const task of this.tasks.list(auth.orgId, auth.agentId)) {
        const found = task.pushConfigs.find((config) => config.id === wantedConfigId);
        if (found !== undefined) {
          return found;
        }
      }
    }
    throw taskNotFound(ref.id ?? ref.taskId ?? 'unknown');
  }

  private pickPushConfig(
    task: A2ATaskRecord,
    configId: string | undefined,
  ): A2APushNotificationConfig {
    if (configId !== undefined) {
      const found = task.pushConfigs.find((config) => config.id === configId);
      if (found === undefined) {
        throw pushConfigNotFoundError(task.id, configId);
      }
      return found;
    }
    if (task.pushConfigs.length === 1) {
      return task.pushConfigs[0] as A2APushNotificationConfig;
    }
    if (task.pushConfigs.length === 0) {
      throw pushConfigNotFoundError(task.id, '(none)');
    }
    throw new A2AProtocolError({
      code: A2A_ERROR_CODES.invalidParams,
      message: 'params.pushNotificationConfigId is required when a task has multiple configs',
      reason: 'INVALID_PARAMS',
    });
  }

  private consumeInBackground(task: A2ATaskRecord, events: AsyncIterable<SessionEvent>): void {
    void (async () => {
      try {
        for await (const _event of this.pump(task, events)) {
          // Background pump only updates task state.
        }
      } catch {
        // pump maps stream failures into the task status
      }
    })();
  }

  private publishTaskEvents(task: A2ATaskRecord, events: readonly A2AStreamResponse[]): void {
    if (events.length === 0) {
      return;
    }
    this.tasks.save(task.orgId);
    for (const event of events) {
      this.hub.publish(task.id, [event]);
      this.dispatchPush(task, event);
    }
  }

  private dispatchPush(task: A2ATaskRecord, event: A2AStreamResponse): void {
    if (task.pushConfigs.length === 0) {
      return;
    }
    const payload = buildA2APushPayload(task, event);
    if (payload === null) {
      return;
    }
    for (const config of [...task.pushConfigs]) {
      const delivery = buildA2APushDelivery(config, payload);
      this.sendPush(delivery);
    }
  }

  private sendPush(delivery: A2APushDelivery): void {
    try {
      void Promise.resolve(this.pushSender.send(delivery)).catch(() => {
        // webhook delivery is best-effort
      });
    } catch {
      // synchronous sender failures are ignored as well
    }
  }

  private async *pump(
    task: A2ATaskRecord,
    events: AsyncIterable<SessionEvent>,
  ): AsyncGenerator<A2AStreamResponse> {
    try {
      let ended = false;
      for await (const event of events) {
        const mapped = applySessionEventToTask(task, event, nowIso());
        this.publishTaskEvents(task, mapped);
        for (const item of mapped) {
          yield item;
        }
        if (isA2ATaskStreamEnd(task.state)) {
          ended = true;
          this.hub.close(task.id);
          break;
        }
      }
      if (!ended && !isA2ATaskStreamEnd(task.state)) {
        const mapped = markTaskFailed(
          task,
          'Run event stream ended before the task reached a terminal state',
          nowIso(),
        );
        this.publishTaskEvents(task, mapped);
        for (const item of mapped) {
          yield item;
        }
        this.hub.close(task.id);
      }
    } catch (error) {
      if (!isA2ATaskStreamEnd(task.state)) {
        const mapped = markTaskFailed(task, messageOf(error), nowIso());
        this.publishTaskEvents(task, mapped);
        for (const item of mapped) {
          yield item;
        }
        this.hub.close(task.id);
      }
    }
  }

  private async *streamEvents(
    task: A2ATaskRecord,
    events: AsyncIterable<SessionEvent>,
    historyLength: number | undefined,
    prelude: readonly A2AStreamResponse[],
  ): AsyncGenerator<A2AStreamResponse> {
    yield { task: toA2ATask(task, historyLength) };
    for (const item of prelude) {
      yield item;
    }
    for await (const item of this.pump(task, events)) {
      yield item;
    }
  }
}

function taskNotFound(taskId: string): A2AProtocolError {
  return new A2AProtocolError({
    code: A2A_ERROR_CODES.taskNotFound,
    message: `Task not found: ${taskId}`,
    reason: 'TASK_NOT_FOUND',
    metadata: { taskId },
  });
}

function okResponse(id: JsonRpcId, result: unknown): A2AJsonRpcOutcome {
  return {
    kind: 'response',
    httpStatus: 200,
    response: jsonRpcSuccessResponse(id, result),
  };
}
