// biome-ignore-all lint/style/noExcessiveLinesPerFile: ACP JSON-RPC lifecycle, permissions and turn streaming live together
// biome-ignore-all lint/complexity/noExcessiveCognitiveComplexity: protocol handlers are kept flat for readability
import type { HarnessStreamEvent } from 'harnesys';
import type {
  HarnessDriverSession,
  HarnessPermissionReply,
  HarnessSessionInput,
  HarnessTurnRequest,
} from '../driver.ts';
import {
  type AcpToolState,
  acpInitializeParams,
  acpMcpServers,
  acpPromptResponseEvents,
  acpToolUpdateEvents,
  commandFromInput,
  contentBlockText,
  selectPermissionOption,
} from './acp-protocol.ts';
import { baseEnv, resolveExecutable } from './probe.ts';
import { isRecord, redactedTail, redactSecrets, resumeReply, stringValue } from './protocol.ts';
import { AsyncQueue, ChildLineProcess } from './shared.ts';

interface AcpPendingPermission {
  nativeId: number | string;
  options: unknown[];
}

interface AcpRpcRequest {
  method: string;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer?: ReturnType<typeof setTimeout>;
}

export class AcpDriverSession implements HarnessDriverSession {
  readonly driverId: string;
  private sessionId: string | null = null;
  private agentCapabilities: Record<string, unknown> = {};
  private child: ChildLineProcess | null = null;
  private readonly queue = new AsyncQueue<HarnessStreamEvent>();
  private readonly pending = new Map<string, AcpPendingPermission>();
  private readonly rpc = new Map<number, AcpRpcRequest>();
  private readonly toolStates = new Map<string, AcpToolState>();
  private nextId = 1;
  private turnSeq = 0;
  private turnText = '';
  private cancelReason = '';
  private turnActive = false;
  private awaitingResume = false;
  private segmentActive = false;
  private initialized = false;
  private closed = false;
  private exited = false;
  private exitMessage = '';
  private modeSwitchSupported = false;
  private readonly command: string[];
  private readonly cwd: string;

  constructor(
    private readonly input: HarnessSessionInput,
    defaultCommand: string[],
    driverId: string,
  ) {
    this.driverId = driverId;
    this.command = commandFromInput(input, defaultCommand);
    this.cwd = input.cwd || process.cwd();
  }

  get nativeSessionId(): string | null {
    return this.sessionId ?? this.input.resumeNativeSessionId ?? null;
  }

  async initialize(): Promise<void> {
    if (this.initialized) {
      return;
    }
    const env = baseEnv(this.input.env);
    const requested =
      this.command[0] === 'acp'
        ? this.input.binaryPath?.trim() || this.command[0] || 'acp'
        : (this.command[0] ?? '');
    const binary = resolveExecutable(requested, env);
    if (binary === null) {
      throw new Error(`ACP agent binary not found: ${requested}`);
    }
    this.child = new ChildLineProcess([binary, ...this.command.slice(1)], {
      cwd: this.cwd,
      env,
      onLine: (line) => this.handleLine(line),
      onExit: (code) => this.handleExit(code),
    });
    this.initialized = true;
    try {
      const init = await this.request('initialize', acpInitializeParams(), 30_000);
      const initRecord = isRecord(init) ? init : {};
      this.agentCapabilities = isRecord(initRecord.agentCapabilities)
        ? initRecord.agentCapabilities
        : {};
      const mcpServers = acpMcpServers(this.input);
      let sessionResponse: unknown;
      if (this.input.resumeNativeSessionId !== undefined) {
        sessionResponse = await this.loadExistingSession(
          this.input.resumeNativeSessionId,
          mcpServers,
        );
      } else {
        sessionResponse = await this.request('session/new', { cwd: this.cwd, mcpServers }, 30_000);
        const sessionId = isRecord(sessionResponse)
          ? stringValue(sessionResponse.sessionId)
          : undefined;
        if (sessionId === undefined || sessionId.length === 0) {
          throw new Error('ACP agent did not return a sessionId');
        }
        this.sessionId = sessionId;
      }
      this.modeSwitchSupported = acpAdvertisesModes(sessionResponse);
      await this.applySessionMode();
    } catch (error) {
      await this.close();
      throw error;
    }
  }

  private async loadExistingSession(resumeId: string, mcpServers: unknown[]): Promise<unknown> {
    const params = { sessionId: resumeId, cwd: this.cwd, mcpServers };
    if (this.agentCapabilities.loadSession === true) {
      const response = await this.request('session/load', params, 30_000);
      this.sessionId = resumeId;
      return response;
    }
    const sessionCaps = isRecord(this.agentCapabilities.sessionCapabilities)
      ? this.agentCapabilities.sessionCapabilities
      : null;
    if (sessionCaps?.resume !== undefined && sessionCaps?.resume !== null) {
      const response = await this.request('session/resume', params, 30_000);
      this.sessionId = resumeId;
      return response;
    }
    throw new Error('ACP agent does not support session load or resume');
  }

  private async applySessionMode(): Promise<void> {
    const mode = this.input.mode?.trim();
    if (
      mode === undefined ||
      mode.length === 0 ||
      !this.modeSwitchSupported ||
      this.sessionId === null
    ) {
      return;
    }
    await this.request('session/set_mode', { sessionId: this.sessionId, modeId: mode }, 10_000);
  }

  private request(method: string, params: unknown, timeoutMs: number): Promise<unknown> {
    if (this.closed || this.exited || this.child === null) {
      return Promise.reject(new Error('ACP session is not running'));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const entry: AcpRpcRequest = { method, resolve, reject };
      if (timeoutMs > 0) {
        entry.timer = setTimeout(() => {
          this.rpc.delete(id);
          reject(new Error(`ACP request timed out for ${method}`));
        }, timeoutMs);
      }
      this.rpc.set(id, entry);
      this.child?.writeLine({ jsonrpc: '2.0', id, method, params });
    });
  }

  private notify(method: string, params: unknown): void {
    if (this.closed || this.exited || this.child === null) {
      return;
    }
    this.child.writeLine({ jsonrpc: '2.0', method, params });
  }

  private respond(nativeId: number | string, result: unknown, errorMessage?: string): void {
    if (this.closed || this.child === null) {
      return;
    }
    if (errorMessage !== undefined) {
      this.child.writeLine({
        jsonrpc: '2.0',
        id: nativeId,
        error: { code: -32601, message: errorMessage },
      });
      return;
    }
    this.child.writeLine({ jsonrpc: '2.0', id: nativeId, result });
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
      if (parsed.id !== undefined) {
        this.handleServerRequest(parsed);
      } else if (parsed.method === 'session/update') {
        this.handleNotification(parsed.params);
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
    const message = stringValue(frame.error.message) ?? 'Unknown ACP error';
    const code = frame.error.code;
    pending.reject(
      new Error(
        `ACP ${pending.method} failed${code === undefined ? '' : ` (${String(code)})`}: ${redactSecrets(message)}`,
      ),
    );
  }

  private handleServerRequest(frame: Record<string, unknown>): void {
    const method = stringValue(frame.method) ?? '';
    const params = isRecord(frame.params) ? frame.params : {};
    const nativeId =
      typeof frame.id === 'number' || typeof frame.id === 'string' ? frame.id : String(frame.id);
    if (method !== 'session/request_permission') {
      this.respond(nativeId, undefined, `Unsupported ACP client request: ${method}`);
      return;
    }
    if (!this.turnActive) {
      this.respond(nativeId, { outcome: { outcome: 'cancelled' } });
      return;
    }
    const askId = String(nativeId);
    const options = Array.isArray(params.options) ? params.options : [];
    const toolCall = isRecord(params.toolCall) ? params.toolCall : {};
    this.pending.set(askId, { nativeId, options });
    this.awaitingResume = true;
    this.queue.push({
      type: 'ask',
      askId,
      schema: {},
      source: 'permission',
      prompt: stringValue(toolCall.title) ?? `Allow ${stringValue(toolCall.name) ?? 'tool'}?`,
      tool: {
        name:
          stringValue(toolCall.name) ??
          stringValue(toolCall.title) ??
          stringValue(toolCall.kind) ??
          'tool',
        input: toolCall.rawInput ?? {},
        toolCallId: stringValue(toolCall.toolCallId) ?? askId,
      },
    });
  }

  private handleNotification(params: unknown): void {
    if (!isRecord(params)) {
      return;
    }
    const sessionId = stringValue(params.sessionId);
    if (sessionId !== undefined && this.sessionId !== null && sessionId !== this.sessionId) {
      return;
    }
    if (!this.turnActive) {
      return;
    }
    const update = isRecord(params.update) ? params.update : {};
    const updateType = stringValue(update.sessionUpdate);
    if (updateType === 'agent_message_chunk') {
      const text = contentBlockText(update.content);
      if (text.length > 0) {
        const id = stringValue(update.messageId);
        this.emit({ type: 'text-delta', text, ...(id === undefined ? {} : { id }) });
      }
      return;
    }
    if (updateType === 'agent_thought_chunk') {
      const text = contentBlockText(update.content);
      if (text.length > 0) {
        const id = stringValue(update.messageId);
        this.emit({ type: 'reasoning-delta', text, ...(id === undefined ? {} : { id }) });
      }
      return;
    }
    if (updateType === 'tool_call' || updateType === 'tool_call_update') {
      for (const event of acpToolUpdateEvents(
        update,
        updateType === 'tool_call',
        this.toolStates,
      )) {
        this.emit(event);
      }
      return;
    }
    if (updateType === 'plan') {
      const entries = Array.isArray(update.entries) ? update.entries : [];
      this.emit({
        type: 'tool',
        phase: 'completed',
        toolCallId: `plan:${this.sessionId ?? 'session'}`,
        name: 'plan',
        output: { entries },
      });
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

  private startPrompt(text: string): void {
    const seq = this.turnSeq;
    const sessionId = this.sessionId;
    if (sessionId === null) {
      this.queue.push({
        type: 'run.failed',
        code: 'acp_session_missing',
        message: 'No ACP session',
      });
      return;
    }
    void this.request('session/prompt', { sessionId, prompt: [{ type: 'text', text }] }, 0)
      .then((response) => this.handlePromptResponse(seq, response))
      .catch((error: unknown) => this.handlePromptError(seq, error));
  }

  private handlePromptResponse(seq: number, response: unknown): void {
    if (seq !== this.turnSeq || !this.turnActive) {
      return;
    }
    for (const event of acpPromptResponseEvents(
      response,
      this.input.model ?? '',
      this.turnText,
      this.cancelReason,
    )) {
      this.emit(event);
    }
    this.answerPendingPermissions();
    this.turnActive = false;
    this.awaitingResume = false;
  }

  private handlePromptError(seq: number, error: unknown): void {
    if (seq !== this.turnSeq || !this.turnActive) {
      return;
    }
    const message = error instanceof Error ? error.message : String(error);
    this.emit({
      type: 'run.failed',
      code: 'acp_error',
      message: redactSecrets(message).slice(0, 1200),
    });
    this.answerPendingPermissions();
    this.turnActive = false;
    this.awaitingResume = false;
  }

  private answerPendingPermissions(approved: boolean | null = null): void {
    for (const pending of this.pending.values()) {
      let result: unknown = { outcome: { outcome: 'cancelled' } };
      if (approved !== null) {
        const optionId = selectPermissionOption(pending.options, approved);
        if (optionId !== undefined) {
          result = { outcome: { outcome: 'selected', optionId } };
        }
      }
      this.respond(pending.nativeId, result);
    }
    this.pending.clear();
  }

  private handleExit(code: number): void {
    this.exited = true;
    const tail = redactedTail(this.child?.stderrText() ?? '');
    const detail = `ACP agent exited unexpectedly (${code})${tail.length > 0 ? `: ${tail}` : ''}`;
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
      this.queue.push({ type: 'run.failed', code: 'acp_exit', message: detail });
      this.turnActive = false;
      this.awaitingResume = false;
      this.pending.clear();
    }
  }

  async *runTurn(request: HarnessTurnRequest): AsyncIterable<HarnessStreamEvent> {
    if (this.closed) {
      throw new Error('ACP session is closed');
    }
    if (!this.initialized) {
      await this.initialize();
    }
    if (this.exited) {
      yield {
        type: 'run.failed',
        code: 'acp_exit',
        message: this.exitMessage || 'ACP agent is not running',
      };
      return;
    }
    await this.prepareTurn(request);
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

  private async prepareTurn(request: HarnessTurnRequest): Promise<void> {
    if (request.resume !== undefined && request.resume !== null) {
      const askId = request.resume.askId;
      if (!this.pending.has(askId)) {
        throw new Error(`No pending ACP permission request: ${askId}`);
      }
      await this.respondPermission(askId, resumeReply(request.resume));
      return;
    }
    if (request.input === null) {
      throw new Error('ACP turn requires input or a resume answer');
    }
    if (this.turnActive) {
      throw new Error(
        this.awaitingResume
          ? 'ACP session is waiting for permission resolution'
          : 'ACP session already has an active turn',
      );
    }
    this.beginTurn();
    this.startPrompt(request.input.text);
  }

  private beginTurn(): void {
    this.queue.clear();
    this.pending.clear();
    this.toolStates.clear();
    this.turnSeq += 1;
    this.turnText = '';
    this.cancelReason = '';
    this.turnActive = true;
    this.awaitingResume = false;
  }

  async respondPermission(requestId: string, reply: HarnessPermissionReply): Promise<void> {
    const pending = this.pending.get(requestId);
    if (pending === undefined) {
      throw new Error(`No pending ACP permission request: ${requestId}`);
    }
    this.pending.delete(requestId);
    const optionId = selectPermissionOption(pending.options, reply.approved);
    this.respond(
      pending.nativeId,
      optionId === undefined
        ? { outcome: { outcome: 'cancelled' } }
        : { outcome: { outcome: 'selected', optionId } },
    );
    this.awaitingResume = this.pending.size > 0;
  }

  async cancel(reason: string): Promise<void> {
    if (this.closed) {
      return;
    }
    this.cancelReason = reason;
    this.answerPendingPermissions();
    const active = this.turnActive;
    if (active && this.sessionId !== null) {
      this.notify('session/cancel', { sessionId: this.sessionId });
    }
    this.turnSeq += 1;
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
    const active = this.turnActive;
    if (active && this.sessionId !== null && this.child !== null) {
      this.notify('session/cancel', { sessionId: this.sessionId });
    }
    this.answerPendingPermissions();
    const sessionCaps = isRecord(this.agentCapabilities.sessionCapabilities)
      ? this.agentCapabilities.sessionCapabilities
      : null;
    const shouldCloseSession =
      this.sessionId !== null &&
      sessionCaps?.close !== undefined &&
      sessionCaps?.close !== null &&
      !this.exited &&
      this.child !== null;
    const closingRequest = shouldCloseSession
      ? this.request('session/close', { sessionId: this.sessionId }, 1000).catch(() => undefined)
      : Promise.resolve();
    this.closed = true;
    this.turnActive = false;
    this.awaitingResume = false;
    await closingRequest;
    for (const entry of this.rpc.values()) {
      if (entry.timer !== undefined) {
        clearTimeout(entry.timer);
      }
      entry.reject(new Error('ACP session is closed'));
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

function acpAdvertisesModes(sessionResponse: unknown): boolean {
  if (!isRecord(sessionResponse)) {
    return false;
  }
  if (isRecord(sessionResponse.modes)) {
    const available = sessionResponse.modes.availableModes;
    if (Array.isArray(available) && available.length > 0) {
      return true;
    }
  }
  if (Array.isArray(sessionResponse.availableModes) && sessionResponse.availableModes.length > 0) {
    return true;
  }
  const configOptions = Array.isArray(sessionResponse.configOptions)
    ? sessionResponse.configOptions
    : [];
  for (const option of configOptions) {
    if (!isRecord(option)) {
      continue;
    }
    const id = stringValue(option.id);
    const category = stringValue(option.category);
    const isMode = id === 'mode' || category === 'mode';
    if (isMode && Array.isArray(option.options) && option.options.length > 0) {
      return true;
    }
  }
  return false;
}
