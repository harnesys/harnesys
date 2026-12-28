// biome-ignore-all lint/style/noExcessiveLinesPerFile: Codex app-server JSON-RPC lifecycle, approvals and turn streaming live together
// biome-ignore-all lint/complexity/noExcessiveCognitiveComplexity: protocol handlers are kept flat for readability
import type { HarnessStreamEvent } from 'harnesys';
import type {
  HarnessDriverSession,
  HarnessPermissionReply,
  HarnessSessionInput,
  HarnessTurnRequest,
} from '../driver.ts';
import { type CodexItemContext, codexItemEvents, codexUsageEvent } from './codex-items.ts';
import { validCodexEffort } from './codex-options.ts';
import {
  type CodexPermissionKind,
  codexCancelResult,
  codexErrorCode,
  codexPermissionResult,
  codexThreadParams,
  mapCodexServerRequest,
} from './codex-protocol.ts';
import { baseEnv, resolveExecutable } from './probe.ts';
import { isRecord, redactedTail, redactSecrets, resumeReply, stringValue } from './protocol.ts';
import { AsyncQueue, ChildLineProcess } from './shared.ts';

interface PendingCodexPermission {
  nativeId: number | string;
  kind: CodexPermissionKind;
  params: Record<string, unknown>;
}

interface CodexRequest {
  method: string;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer?: ReturnType<typeof setTimeout>;
}

export class CodexDriverSession implements HarnessDriverSession {
  readonly driverId = 'codex';
  private sessionId: string | null = null;
  private resolvedModel = '';
  private child: ChildLineProcess | null = null;
  private readonly queue = new AsyncQueue<HarnessStreamEvent>();
  private readonly pending = new Map<string, PendingCodexPermission>();
  private readonly rpc = new Map<number, CodexRequest>();
  private readonly toolNames = new Map<string, string>();
  private readonly streamedText = new Set<string>();
  private readonly streamedReasoning = new Set<string>();
  private readonly requestedTools = new Set<string>();
  private readonly cancelledTurns = new Set<string>();
  private nextId = 1;
  private activeTurnId: string | null = null;
  private turnText = '';
  private lastAgentText = '';
  private lastTurnError = '';
  private cancelReason = '';
  private turnActive = false;
  private awaitingResume = false;
  private segmentActive = false;
  private initialized = false;
  private closed = false;
  private exited = false;
  private exitMessage = '';

  constructor(private readonly input: HarnessSessionInput) {}

  get nativeSessionId(): string | null {
    return this.sessionId ?? this.input.resumeNativeSessionId ?? null;
  }

  async initialize(): Promise<void> {
    if (this.initialized) {
      return;
    }
    const env = baseEnv(this.input.env);
    const requested =
      this.input.binaryPath?.trim() ||
      stringValue(this.input.options?.binaryPath)?.trim() ||
      process.env.HARNESYS_CODEX_BINARY?.trim() ||
      'codex';
    const binary = resolveExecutable(requested, env);
    if (binary === null) {
      throw new Error(`Codex CLI not found: ${requested}`);
    }
    this.child = new ChildLineProcess([binary, 'app-server', '--stdio'], {
      cwd: this.input.cwd || process.cwd(),
      env,
      onLine: (line) => this.handleLine(line),
      onExit: (code) => this.handleExit(code),
    });
    this.initialized = true;
    try {
      await this.startThread();
    } catch (error) {
      await this.close();
      throw error;
    }
  }

  private async startThread(): Promise<void> {
    await this.request(
      'initialize',
      {
        clientInfo: { name: 'harnesys', title: 'Harnesys', version: '0.1.0' },
        capabilities: { experimentalApi: true, mcpServerOpenaiFormElicitation: true },
      },
      15_000,
    );
    this.notify('initialized', {});
    const resumeId = this.input.resumeNativeSessionId;
    const response =
      resumeId === undefined
        ? await this.request('thread/start', codexThreadParams(this.input), 20_000)
        : await this.request(
            'thread/resume',
            {
              ...codexThreadParams(this.input, true),
              threadId: resumeId,
              excludeTurns: true,
            },
            20_000,
          );
    const record = isRecord(response) ? response : {};
    const thread = isRecord(record.thread) ? record.thread : {};
    const threadId = stringValue(thread.id);
    if (threadId === undefined || threadId.length === 0) {
      throw new Error('Codex app-server did not return a thread id');
    }
    this.sessionId = threadId;
    const model = stringValue(record.model);
    if (model !== undefined && model.length > 0) {
      this.resolvedModel = model;
    }
  }

  private request(method: string, params: unknown, timeoutMs: number): Promise<unknown> {
    if (this.closed || this.exited || this.child === null) {
      return Promise.reject(new Error('Codex app-server is not running'));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const entry: CodexRequest = { method, resolve, reject };
      if (timeoutMs > 0) {
        entry.timer = setTimeout(() => {
          this.rpc.delete(id);
          reject(new Error(`Codex app-server request timed out for ${method}`));
        }, timeoutMs);
      }
      this.rpc.set(id, entry);
      this.child?.writeLine({ id, method, params });
    });
  }

  private notify(method: string, params?: unknown): void {
    if (this.closed || this.exited || this.child === null) {
      return;
    }
    this.child.writeLine(params === undefined ? { method } : { method, params });
  }

  private respond(nativeId: number | string, result: unknown, error?: string): void {
    if (this.closed || this.child === null) {
      return;
    }
    if (error !== undefined) {
      this.child.writeLine({ id: nativeId, error: { code: -32601, message: error } });
    } else {
      this.child.writeLine({ id: nativeId, result });
    }
  }

  private handleLine(line: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      return;
    }
    if (!isRecord(parsed)) {
      return;
    }
    if (typeof parsed.method === 'string') {
      const params = isRecord(parsed.params) ? parsed.params : {};
      if (parsed.id !== undefined) {
        this.handleServerRequest(parsed);
      } else {
        this.handleNotification(parsed.method, params);
      }
      return;
    }
    if (parsed.id !== undefined) {
      this.handleResponse(parsed);
    }
  }

  private handleResponse(frame: Record<string, unknown>): void {
    const id = typeof frame.id === 'number' ? frame.id : Number(frame.id);
    const pending = this.rpc.get(id);
    if (pending === undefined) {
      return;
    }
    this.rpc.delete(id);
    if (pending.timer !== undefined) {
      clearTimeout(pending.timer);
    }
    if (!isRecord(frame.error)) {
      pending.resolve(frame.result);
      return;
    }
    const message = stringValue(frame.error.message) ?? 'Unknown Codex app-server error';
    const code = frame.error.code;
    pending.reject(
      new Error(
        `Codex app-server ${pending.method} failed${code === undefined ? '' : ` (${String(code)})`}: ${redactSecrets(message)}`,
      ),
    );
  }

  private handleServerRequest(frame: Record<string, unknown>): void {
    const method = stringValue(frame.method) ?? '';
    const params = isRecord(frame.params) ? frame.params : {};
    const nativeId =
      typeof frame.id === 'number' || typeof frame.id === 'string' ? frame.id : String(frame.id);
    const mapping = mapCodexServerRequest(method, params, nativeId);
    if (mapping === null) {
      this.respond(nativeId, undefined, `Unsupported Codex app-server request: ${method}`);
      return;
    }
    if (!this.turnActive) {
      this.respond(nativeId, codexCancelResult(mapping.kind, params));
      return;
    }
    this.pending.set(String(nativeId), { nativeId, kind: mapping.kind, params });
    this.awaitingResume = true;
    this.queue.push(mapping.ask);
  }

  private matchesTurn(turnId: string | undefined): boolean {
    if (turnId === undefined) {
      return true;
    }
    if (this.cancelledTurns.has(turnId)) {
      return false;
    }
    return this.activeTurnId === null || turnId === this.activeTurnId;
  }

  private handleNotification(method: string, params: Record<string, unknown>): void {
    const threadId = stringValue(params.threadId);
    if (threadId !== undefined && this.sessionId !== null && threadId !== this.sessionId) {
      return;
    }
    if (!this.turnActive) {
      return;
    }
    const turn = isRecord(params.turn) ? params.turn : null;
    const turnId = stringValue(params.turnId) ?? (turn === null ? undefined : stringValue(turn.id));
    if (!this.matchesTurn(turnId)) {
      return;
    }
    if (method === 'thread/tokenUsage/updated') {
      const usage = codexUsageEvent(params, this.resolvedModel || this.input.model || '');
      if (usage !== null) {
        this.emit(usage);
      }
      return;
    }
    this.handleTurnNotification(method, params);
    this.handleItemNotification(method, params);
  }

  private handleTurnNotification(method: string, params: Record<string, unknown>): void {
    if (method === 'turn/started') {
      const turn = isRecord(params.turn) ? params.turn : {};
      const startedId = stringValue(turn.id);
      if (startedId !== undefined && this.activeTurnId === null) {
        this.activeTurnId = startedId;
      }
      return;
    }
    if (method === 'error') {
      const error = isRecord(params.error) ? params.error : {};
      this.lastTurnError = redactSecrets(stringValue(error.message) ?? 'Codex error');
      if (params.willRetry === true) {
        this.emit({
          type: 'model.retry',
          attempt: 1,
          maxRetries: 5,
          delayMs: 1000,
          message: this.lastTurnError,
        });
      }
      return;
    }
    if (method === 'turn/completed') {
      this.handleTurnCompleted(params);
    }
  }

  private handleItemNotification(method: string, params: Record<string, unknown>): void {
    if (method === 'item/agentMessage/delta') {
      const delta = stringValue(params.delta) ?? '';
      const itemId = stringValue(params.itemId);
      if (delta.length > 0) {
        if (itemId !== undefined) {
          this.streamedText.add(itemId);
        }
        this.emit({
          type: 'text-delta',
          text: delta,
          ...(itemId === undefined ? {} : { id: itemId }),
        });
      }
      return;
    }
    if (method === 'item/reasoning/summaryTextDelta' || method === 'item/reasoning/textDelta') {
      const delta = stringValue(params.delta) ?? '';
      const itemId = stringValue(params.itemId);
      if (delta.length > 0) {
        if (itemId !== undefined) {
          this.streamedReasoning.add(itemId);
        }
        this.emit({
          type: 'reasoning-delta',
          text: delta,
          ...(itemId === undefined ? {} : { id: itemId }),
        });
      }
      return;
    }
    if (method === 'item/started' || method === 'item/completed') {
      this.emitItem(params.item, method === 'item/started');
      return;
    }
    if (method === 'item/commandExecution/outputDelta') {
      this.emitToolDelta(params, 'shell');
      return;
    }
    if (method === 'item/fileChange/outputDelta') {
      this.emitToolDelta(params, 'apply_patch');
    }
  }

  private emitToolDelta(params: Record<string, unknown>, fallbackName: string): void {
    const delta = stringValue(params.delta) ?? '';
    const itemId = stringValue(params.itemId);
    if (delta.length > 0 && itemId !== undefined) {
      this.emit({
        type: 'tool',
        phase: 'streaming',
        toolCallId: itemId,
        name: this.toolNames.get(itemId) ?? fallbackName,
        delta,
      });
    }
  }

  private emitItem(rawItem: unknown, started: boolean): void {
    const ctx: CodexItemContext = {
      streamedText: this.streamedText,
      streamedReasoning: this.streamedReasoning,
      requestedTools: this.requestedTools,
      toolNames: this.toolNames,
      nextId: () => this.nextId++,
    };
    for (const event of codexItemEvents(rawItem, started, ctx)) {
      if (event.type === 'text-delta' && event.id !== undefined) {
        this.lastAgentText = this.turnText + event.text;
      }
      this.emit(event);
    }
  }

  private emit(event: HarnessStreamEvent): void {
    if (!this.turnActive) {
      return;
    }
    if (event.type === 'text-delta') {
      this.turnText += event.text;
    }
    this.queue.push(event);
  }

  private handleTurnCompleted(params: Record<string, unknown>): void {
    const turn = isRecord(params.turn) ? params.turn : {};
    const turnId = stringValue(turn.id);
    if (turnId !== undefined && this.activeTurnId !== null && turnId !== this.activeTurnId) {
      return;
    }
    const status = stringValue(turn.status) ?? '';
    if (status === 'inProgress') {
      return;
    }
    if (status === 'completed') {
      const text = this.turnText || this.lastAgentText;
      this.emit({ type: 'run.completed', ...(text.length > 0 ? { text } : {}) });
    } else if (status === 'failed') {
      const error = isRecord(turn.error) ? turn.error : {};
      const message = stringValue(error.message) || this.lastTurnError || 'Codex turn failed';
      this.emit({
        type: 'run.failed',
        code: codexErrorCode(error.codexErrorInfo) ?? 'codex_failed',
        message: redactSecrets(message).slice(0, 1200),
      });
    } else if (status === 'interrupted') {
      this.emit({ type: 'run.cancelled', reason: this.cancelReason || 'interrupted' });
    }
    this.answerPendingAsCancelled();
    this.turnActive = false;
    this.awaitingResume = false;
  }

  private answerPendingAsCancelled(): void {
    for (const pending of this.pending.values()) {
      this.respond(pending.nativeId, codexCancelResult(pending.kind, pending.params));
    }
    this.pending.clear();
  }

  private handleExit(code: number): void {
    this.exited = true;
    const tail = redactedTail(this.child?.stderrText() ?? '');
    const detail = `Codex app-server exited unexpectedly (${code})${tail.length > 0 ? `: ${tail}` : ''}`;
    this.exitMessage = detail;
    for (const entry of this.rpc.values()) {
      if (entry.timer !== undefined) {
        clearTimeout(entry.timer);
      }
      entry.reject(new Error(detail));
    }
    this.rpc.clear();
    if (this.closed) {
      return;
    }
    if (this.turnActive || this.awaitingResume) {
      this.queue.push({ type: 'run.failed', code: 'codex_exit', message: detail });
      this.turnActive = false;
      this.awaitingResume = false;
      this.pending.clear();
    }
  }

  async *runTurn(request: HarnessTurnRequest): AsyncIterable<HarnessStreamEvent> {
    if (this.closed) {
      throw new Error('Codex session is closed');
    }
    if (!this.initialized) {
      await this.initialize();
    }
    if (this.exited) {
      yield {
        type: 'run.failed',
        code: 'codex_exit',
        message: this.exitMessage || 'Codex app-server is not running',
      };
      return;
    }
    const failure = await this.prepareTurn(request);
    if (failure !== null) {
      yield failure;
      return;
    }
    const onAbort = (): void => {
      void this.cancel(String(request.signal?.reason ?? 'cancelled')).catch(() => undefined);
    };
    if (request.signal?.aborted) {
      onAbort();
    } else {
      request.signal?.addEventListener('abort', onAbort, { once: true });
    }
    this.segmentActive = true;
    try {
      for await (const event of this.queue) {
        yield event;
        if (
          event.type === 'ask' ||
          event.type === 'run.completed' ||
          event.type === 'run.failed' ||
          event.type === 'run.cancelled'
        ) {
          return;
        }
      }
    } finally {
      request.signal?.removeEventListener('abort', onAbort);
      this.segmentActive = false;
    }
  }

  private async prepareTurn(request: HarnessTurnRequest): Promise<HarnessStreamEvent | null> {
    if (request.resume !== undefined && request.resume !== null) {
      const askId = request.resume.askId;
      if (!this.pending.has(askId)) {
        throw new Error(`No pending Codex permission request: ${askId}`);
      }
      await this.respondPermission(askId, resumeReply(request.resume));
      return null;
    }
    if (request.input === null) {
      throw new Error('Codex turn requires input or a resume answer');
    }
    if (this.turnActive) {
      throw new Error(
        this.awaitingResume
          ? 'Codex session is waiting for permission resolution'
          : 'Codex session already has an active turn',
      );
    }
    this.beginTurn();
    try {
      const response = await this.request(
        'turn/start',
        this.turnParams(request.input.text),
        20_000,
      );
      this.acceptTurnStart(response);
      return null;
    } catch (error) {
      this.turnActive = false;
      this.awaitingResume = false;
      return {
        type: 'run.failed',
        code: 'codex_start_failed',
        message: redactSecrets(error instanceof Error ? error.message : String(error)).slice(
          0,
          1200,
        ),
      };
    }
  }

  private turnParams(text: string): Record<string, unknown> {
    const params: Record<string, unknown> = {
      threadId: this.sessionId,
      input: [{ type: 'text', text, text_elements: [] }],
    };
    const model = this.input.model?.trim();
    if (model !== undefined && model.length > 0) {
      params.model = model;
    }
    const effort = validCodexEffort(this.input.effort ?? this.input.options?.effort);
    if (effort !== undefined) {
      params.effort = effort;
    }
    return params;
  }

  private acceptTurnStart(response: unknown): void {
    const record = isRecord(response) ? response : {};
    const turn = isRecord(record.turn) ? record.turn : {};
    const turnId = stringValue(turn.id);
    if (turnId === undefined) {
      return;
    }
    if (this.turnActive) {
      this.activeTurnId = turnId;
      return;
    }
    this.cancelledTurns.add(turnId);
    if (this.sessionId !== null) {
      void this.request('turn/interrupt', { threadId: this.sessionId, turnId }, 5000).catch(
        () => undefined,
      );
    }
  }

  private beginTurn(): void {
    this.queue.clear();
    this.pending.clear();
    this.toolNames.clear();
    this.streamedText.clear();
    this.streamedReasoning.clear();
    this.requestedTools.clear();
    this.activeTurnId = null;
    this.turnText = '';
    this.lastAgentText = '';
    this.lastTurnError = '';
    this.cancelReason = '';
    this.turnActive = true;
    this.awaitingResume = false;
  }

  async respondPermission(requestId: string, reply: HarnessPermissionReply): Promise<void> {
    const pending = this.pending.get(requestId);
    if (pending === undefined) {
      throw new Error(`No pending Codex permission request: ${requestId}`);
    }
    this.pending.delete(requestId);
    this.respond(pending.nativeId, codexPermissionResult(pending.kind, pending.params, reply));
    this.awaitingResume = this.pending.size > 0;
  }

  async cancel(reason: string): Promise<void> {
    if (this.closed) {
      return;
    }
    this.cancelReason = reason;
    this.answerPendingAsCancelled();
    const active = this.turnActive;
    const turnId = this.activeTurnId;
    if (turnId !== null) {
      this.cancelledTurns.add(turnId);
    }
    if (active && turnId !== null && this.sessionId !== null) {
      void this.request('turn/interrupt', { threadId: this.sessionId, turnId }, 5000).catch(
        () => undefined,
      );
    }
    this.turnActive = false;
    this.awaitingResume = false;
    if (this.segmentActive && active) {
      this.queue.push({ type: 'run.cancelled', reason });
    } else {
      this.queue.clear();
    }
  }

  async close(): Promise<void> {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.turnActive = false;
    this.awaitingResume = false;
    this.pending.clear();
    for (const entry of this.rpc.values()) {
      if (entry.timer !== undefined) {
        clearTimeout(entry.timer);
      }
      entry.reject(new Error('Codex session is closed'));
    }
    this.rpc.clear();
    this.queue.close();
    const child = this.child;
    this.child = null;
    if (child !== null) {
      await child.terminate();
      await Promise.allSettled([child.exited]);
    }
  }
}
