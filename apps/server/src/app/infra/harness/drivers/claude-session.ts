// biome-ignore-all lint/style/noExcessiveLinesPerFile: Claude stream-json lifecycle, permission pause/resume and turn streaming live together
// biome-ignore-all lint/complexity/noExcessiveCognitiveComplexity: protocol handlers are kept flat for readability
import type { HarnessStreamEvent } from 'harnesys';
import type {
  HarnessDriverSession,
  HarnessPermissionReply,
  HarnessSessionInput,
  HarnessTurnRequest,
} from '../driver.ts';
import { buildClaudeArgv, claudeResultEvents, claudeToolResultEvent } from './claude-protocol.ts';
import { baseEnv, randomRequestId, resolveExecutable, withTimeout } from './probe.ts';
import { isRecord, redactedTail, resumeReply, stringValue } from './protocol.ts';
import { AsyncQueue, ChildLineProcess } from './shared.ts';

interface PendingClaudePermission {
  kind: 'permission' | 'ask_user_question' | 'elicitation';
  nativeRequestId: string | number;
  input: unknown;
  toolUseId?: string;
  permissionSuggestions?: unknown[];
  questions?: Array<Record<string, unknown>>;
  requestedSchema?: Record<string, unknown>;
}

interface ClaudeSchemaField {
  key: string;
  schema: Record<string, unknown>;
}

function claudeSchemaFields(requestedSchema: Record<string, unknown>): ClaudeSchemaField[] {
  const properties = isRecord(requestedSchema.properties) ? requestedSchema.properties : {};
  const fields: ClaudeSchemaField[] = [];
  for (const [key, value] of Object.entries(properties)) {
    if (isRecord(value)) {
      fields.push({ key, schema: value });
    }
  }
  return fields;
}

function claudeSchemaOptions(field: ClaudeSchemaField | undefined): Array<{
  id: string;
  label: string;
}> {
  if (field === undefined) {
    return [];
  }
  const source = field.schema;
  const items = isRecord(source.items) ? source.items : source;
  const values = Array.isArray(items.enum)
    ? items.enum.filter((entry): entry is string => typeof entry === 'string')
    : [];
  const names = Array.isArray(items.enumNames)
    ? items.enumNames.filter((entry): entry is string => typeof entry === 'string')
    : [];
  return values.map((value, index) => ({ id: value, label: names[index] ?? value }));
}

function claudeSchemaIsPermission(fields: readonly ClaudeSchemaField[]): boolean {
  return (
    fields.length === 1 && fields[0]?.key === 'approved' && fields[0].schema.type === 'boolean'
  );
}

function payloadTextOf(payload: unknown): string {
  if (!isRecord(payload)) {
    return '';
  }
  const optionIds = Array.isArray(payload.optionIds)
    ? payload.optionIds.filter((entry): entry is string => typeof entry === 'string')
    : [];
  if (optionIds.length > 0) {
    return optionIds.join(', ');
  }
  return typeof payload.text === 'string' ? payload.text.trim() : '';
}

function claudeElicitationContent(
  requestedSchema: Record<string, unknown>,
  payload: unknown,
  reply: HarnessPermissionReply,
): Record<string, unknown> {
  const fields = claudeSchemaFields(requestedSchema);
  if (fields.length === 0) {
    return isRecord(payload) ? payload : {};
  }
  const record = isRecord(payload) ? payload : {};
  const content: Record<string, unknown> = {};
  for (const field of fields) {
    const type = typeof field.schema.type === 'string' ? field.schema.type : 'string';
    if (type === 'boolean') {
      let value = reply.approved;
      const direct = record[field.key];
      if (typeof direct === 'boolean') {
        value = direct;
      } else if (typeof record.approved === 'boolean') {
        value = record.approved;
      }
      content[field.key] = value;
      continue;
    }
    if (type === 'array' || type === 'multiselect' || type === 'multi-select') {
      if (Array.isArray(record.optionIds)) {
        content[field.key] = record.optionIds;
      } else if (typeof record.text === 'string' && record.text.length > 0) {
        content[field.key] = [record.text];
      } else {
        content[field.key] = [];
      }
      continue;
    }
    if (type === 'number' || type === 'integer') {
      let raw = 0;
      const directNumber = record[field.key];
      if (typeof record.text === 'string' && record.text.trim() !== '') {
        raw = Number(record.text);
      } else if (typeof directNumber === 'number') {
        raw = directNumber;
      }
      content[field.key] = Number.isFinite(raw) ? raw : 0;
      continue;
    }
    content[field.key] = payloadTextOf(payload);
  }
  return content;
}

function claudePermissionToolNameOf(prompt: string): string | undefined {
  const match = prompt.match(/^allow (?:tool:)?([A-Za-z0-9_.:-]+)\??$/);
  return match?.[1];
}

function claudeAskUserQuestionAnswers(
  questions: readonly Record<string, unknown>[],
  payload: unknown,
): Record<string, string> {
  const first = questions[0];
  const prompt = first === undefined ? undefined : stringValue(first.question);
  return prompt === undefined ? {} : { [prompt]: payloadTextOf(payload) };
}

interface StreamBlock {
  id: string;
  name: string;
}

export class ClaudeDriverSession implements HarnessDriverSession {
  readonly driverId = 'claude';
  private sessionId: string | null = null;
  private resolvedModel = '';
  private child: ChildLineProcess | null = null;
  private readonly queue = new AsyncQueue<HarnessStreamEvent>();
  private readonly pending = new Map<string, PendingClaudePermission>();
  private readonly toolNames = new Map<string, string>();
  private readonly requestedTools = new Set<string>();
  private readonly processedAssistants = new Set<string>();
  private readonly streamBlocks = new Map<number, StreamBlock>();
  private streamedText = false;
  private streamedThinking = false;
  private turnText = '';
  private turnActive = false;
  private awaitingResume = false;
  private segmentActive = false;
  private initialized = false;
  private closed = false;
  private exited = false;
  private exitMessage = '';
  private initResolve: (() => void) | null = null;
  private initReject: ((error: Error) => void) | null = null;
  private lastInitRequestId: string | null = null;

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
      process.env.HARNESYS_CLAUDE_BINARY?.trim() ||
      'claude';
    const binary = resolveExecutable(requested, env);
    if (binary === null) {
      throw new Error(`Claude CLI not found: ${requested}`);
    }
    this.child = new ChildLineProcess(buildClaudeArgv(this.input, binary), {
      cwd: this.input.cwd || process.cwd(),
      env,
      onLine: (line) => this.handleLine(line),
      onExit: (code) => this.handleExit(code),
    });
    this.initialized = true;
    try {
      await this.handshake();
    } catch (error) {
      await this.close();
      throw error;
    }
  }

  private async handshake(): Promise<void> {
    const child = this.child;
    if (child === null) {
      return;
    }
    const requestId = randomRequestId('harnesys-init');
    this.lastInitRequestId = requestId;
    const handshake = new Promise<void>((resolve, reject) => {
      this.initResolve = resolve;
      this.initReject = reject;
    });
    handshake.catch(() => undefined);
    child.writeLine({
      type: 'control_request',
      request_id: requestId,
      request: { subtype: 'initialize', sdkVersion: '0.0.0', protocolVersion: '1.0' },
    });
    const exited = child.exited.then((code) => {
      if (this.initReject !== null) {
        throw new Error(`Claude CLI exited during initialize (${code})${this.stderrSuffix()}`);
      }
    });
    try {
      await withTimeout(Promise.race([handshake, exited]), 10_000, 'Claude initialize timed out');
    } finally {
      this.initResolve = null;
      this.initReject = null;
      this.lastInitRequestId = null;
    }
  }

  private stderrSuffix(): string {
    const tail = redactedTail(this.child?.stderrText() ?? '');
    return tail.length > 0 ? `: ${tail}` : '';
  }

  private handleLine(line: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      return;
    }
    if (isRecord(parsed)) {
      this.handleFrame(parsed);
    }
  }

  private handleFrame(frame: Record<string, unknown>): void {
    const sessionId = stringValue(frame.session_id);
    if (sessionId !== undefined && sessionId.length > 0) {
      this.sessionId = sessionId;
    }
    if (frame.type === 'control_response') {
      this.handleControlResponse(frame);
      return;
    }
    if (frame.type === 'control_request') {
      this.handleControlRequest(frame);
      return;
    }
    if (frame.type === 'system') {
      this.handleSystem(frame);
      return;
    }
    if (frame.type === 'stream_event') {
      this.handleStreamEvent(frame);
      return;
    }
    if (frame.type === 'assistant') {
      this.handleAssistant(frame);
      return;
    }
    if (frame.type === 'user') {
      this.handleUser(frame);
      return;
    }
    if (frame.type === 'result') {
      this.handleResult(frame);
    }
  }

  private handleControlResponse(frame: Record<string, unknown>): void {
    const response = isRecord(frame.response) ? frame.response : {};
    if (response.request_id === this.lastInitRequestId) {
      this.initResolve?.();
      this.initResolve = null;
      this.initReject = null;
    }
  }

  private handleSystem(frame: Record<string, unknown>): void {
    const model = stringValue(frame.model);
    if (model !== undefined && model.length > 0) {
      this.resolvedModel = model;
    }
    if (frame.subtype === 'init') {
      const sessionId = stringValue(frame.session_id);
      if (sessionId !== undefined) {
        this.sessionId = sessionId;
      }
    }
  }

  private handleControlRequest(frame: Record<string, unknown>): void {
    const requestId = frame.request_id;
    const request = isRecord(frame.request) ? frame.request : {};
    const subtype = stringValue(request.subtype);
    const askId = String(requestId);
    const nativeRequestId =
      typeof requestId === 'string' || typeof requestId === 'number' ? requestId : askId;
    if (subtype === 'can_use_tool') {
      const toolName = stringValue(request.tool_name) ?? 'tool';
      const input = request.input ?? {};
      const toolUseId = stringValue(request.tool_use_id) ?? stringValue(request.toolUseId);
      if (toolName === 'AskUserQuestion') {
        this.handleAskUserQuestion({ askId, nativeRequestId, input, request });
        return;
      }
      const suggestions = Array.isArray(request.permission_suggestions)
        ? request.permission_suggestions
        : undefined;
      this.pending.set(askId, {
        kind: 'permission',
        nativeRequestId,
        input,
        ...(toolUseId === undefined ? {} : { toolUseId }),
        ...(suggestions === undefined ? {} : { permissionSuggestions: suggestions }),
      });
      if (!this.turnActive) {
        return;
      }
      this.awaitingResume = true;
      const reason = stringValue(request.decision_reason)?.trim();
      this.queue.push({
        type: 'ask',
        askId,
        schema: {},
        source: 'permission',
        prompt: reason && reason.length > 0 ? reason : `Allow ${toolName}?`,
        tool: { name: toolName, input, toolCallId: toolUseId ?? askId },
      });
      return;
    }
    if (subtype === 'elicitation') {
      this.handleElicitation({ askId, nativeRequestId, request });
      return;
    }
    this.child?.writeLine({
      type: 'control_response',
      response: {
        subtype: 'error',
        request_id: requestId,
        error: `Unsupported Claude control request: ${subtype ?? 'unknown'}`,
      },
    });
  }

  private handleAskUserQuestion(input: {
    askId: string;
    nativeRequestId: string | number;
    input: unknown;
    request: Record<string, unknown>;
  }): void {
    const record = isRecord(input.input) ? input.input : {};
    const questions = (Array.isArray(record.questions) ? record.questions : [])
      .map((entry) => (isRecord(entry) ? entry : null))
      .filter((entry): entry is Record<string, unknown> => entry !== null);
    const first = questions[0];
    const options = (Array.isArray(first?.options) ? first.options : [])
      .map((entry) => (isRecord(entry) ? stringValue(entry.label) : undefined))
      .filter((label): label is string => label !== undefined)
      .map((label) => ({ id: label, label }));
    const toolUseId =
      stringValue(input.request.tool_use_id) ?? stringValue(input.request.toolUseId);
    this.pending.set(input.askId, {
      kind: 'ask_user_question',
      nativeRequestId: input.nativeRequestId,
      input: input.input,
      ...(toolUseId === undefined ? {} : { toolUseId }),
      questions,
    });
    if (!this.turnActive) {
      return;
    }
    this.awaitingResume = true;
    this.queue.push({
      type: 'ask',
      askId: input.askId,
      schema: {
        type: 'object',
        ...(options.length > 0 ? { options } : {}),
        ...(first?.multiSelect === true ? { multi: true } : {}),
      },
      source: 'ask_user',
      prompt: stringValue(first?.question) ?? 'Question',
    });
  }

  private handleElicitation(input: {
    askId: string;
    nativeRequestId: string | number;
    request: Record<string, unknown>;
  }): void {
    const message = stringValue(input.request.message) ?? 'Input required';
    const requestedSchema = isRecord(input.request.requested_schema)
      ? input.request.requested_schema
      : {};
    const fields = claudeSchemaFields(requestedSchema);
    const permission = claudeSchemaIsPermission(fields);
    const property = fields.find((field) => field.key === 'answer') ?? fields[0];
    const options = permission ? [] : claudeSchemaOptions(property);
    const multi =
      property?.schema.type === 'array' ||
      property?.schema.type === 'multiselect' ||
      property?.schema.type === 'multi-select';
    this.pending.set(input.askId, {
      kind: 'elicitation',
      nativeRequestId: input.nativeRequestId,
      input: input.request,
      requestedSchema,
    });
    if (!this.turnActive) {
      return;
    }
    this.awaitingResume = true;
    this.queue.push({
      type: 'ask',
      askId: input.askId,
      schema: {
        type: 'object',
        ...(options.length > 0 ? { options } : {}),
        ...(multi ? { multi: true } : {}),
      },
      source: permission ? 'permission' : 'ask_user',
      prompt: message,
      ...(permission
        ? {
            tool: {
              name: claudePermissionToolNameOf(message) ?? 'harnesys',
              input: input.request,
              toolCallId: input.askId,
            },
          }
        : {}),
    });
  }

  private handleStreamEvent(frame: Record<string, unknown>): void {
    const event = isRecord(frame.event) ? frame.event : null;
    if (event === null) {
      return;
    }
    if (event.type === 'content_block_start') {
      this.handleBlockStart(event);
    } else if (event.type === 'content_block_delta') {
      this.handleBlockDelta(event);
    }
  }

  private handleBlockStart(event: Record<string, unknown>): void {
    const block = isRecord(event.content_block) ? event.content_block : null;
    if (block?.type !== 'tool_use' && block?.type !== 'server_tool_use') {
      return;
    }
    const index = typeof event.index === 'number' ? event.index : -1;
    const id = stringValue(block.id) ?? randomRequestId('tool');
    const name = stringValue(block.name) ?? 'tool';
    this.streamBlocks.set(index, { id, name });
    this.toolNames.set(id, name);
    this.emitToTurn({
      type: 'tool',
      phase: 'streaming',
      toolCallId: id,
      name,
      delta: '',
    });
  }

  private handleBlockDelta(event: Record<string, unknown>): void {
    const delta = isRecord(event.delta) ? event.delta : null;
    if (delta === null) {
      return;
    }
    if (delta.type === 'text_delta') {
      const text = stringValue(delta.text) ?? '';
      if (text.length > 0) {
        this.streamedText = true;
        this.emitToTurn({ type: 'text-delta', text });
      }
      return;
    }
    if (delta.type === 'thinking_delta') {
      const text = stringValue(delta.thinking) ?? stringValue(delta.text) ?? '';
      if (text.length > 0) {
        this.streamedThinking = true;
        this.emitToTurn({ type: 'reasoning-delta', text });
      }
      return;
    }
    this.handleToolInputDelta(event, delta);
  }

  private handleToolInputDelta(
    event: Record<string, unknown>,
    delta: Record<string, unknown>,
  ): void {
    if (delta.type !== 'input_json_delta') {
      return;
    }
    const index = typeof event.index === 'number' ? event.index : -1;
    const block = this.streamBlocks.get(index);
    const partial = stringValue(delta.partial_json) ?? '';
    if (block !== undefined && partial.length > 0) {
      this.emitToTurn({
        type: 'tool',
        phase: 'streaming',
        toolCallId: block.id,
        name: block.name,
        delta: partial,
      });
    }
  }

  private handleAssistant(frame: Record<string, unknown>): void {
    const message = isRecord(frame.message) ? frame.message : {};
    const model = stringValue(message.model);
    if (model !== undefined && model.length > 0) {
      this.resolvedModel = model;
    }
    const messageId = stringValue(message.id);
    if (messageId !== undefined) {
      if (this.processedAssistants.has(messageId)) {
        return;
      }
      this.processedAssistants.add(messageId);
    }
    const content = Array.isArray(message.content) ? message.content : [];
    for (const rawBlock of content) {
      if (isRecord(rawBlock)) {
        this.handleAssistantBlock(rawBlock);
      }
    }
    this.streamedText = false;
    this.streamedThinking = false;
  }

  private handleAssistantBlock(block: Record<string, unknown>): void {
    const blockType = stringValue(block.type);
    if (blockType === 'text') {
      const text = stringValue(block.text) ?? '';
      if (text.length > 0 && !this.streamedText) {
        this.emitToTurn({ type: 'text-delta', text });
      }
      return;
    }
    if (blockType === 'thinking') {
      const text = stringValue(block.thinking) ?? stringValue(block.text) ?? '';
      if (text.length > 0 && !this.streamedThinking) {
        this.emitToTurn({ type: 'reasoning-delta', text });
      }
      return;
    }
    if (blockType !== 'tool_use' && blockType !== 'server_tool_use') {
      return;
    }
    const id = stringValue(block.id) ?? randomRequestId('tool');
    const name = stringValue(block.name) ?? 'tool';
    this.toolNames.set(id, name);
    if (!this.requestedTools.has(id)) {
      this.requestedTools.add(id);
      this.emitToTurn({
        type: 'tool',
        phase: 'requested',
        toolCallId: id,
        name,
        input: block.input ?? {},
      });
    }
  }

  private handleUser(frame: Record<string, unknown>): void {
    const message = isRecord(frame.message) ? frame.message : {};
    const content = Array.isArray(message.content) ? message.content : [];
    for (const rawBlock of content) {
      if (isRecord(rawBlock) && rawBlock.type === 'tool_result') {
        this.emitToTurn(claudeToolResultEvent(rawBlock, this.toolNames));
      }
    }
  }

  private handleResult(frame: Record<string, unknown>): void {
    if (!this.turnActive) {
      return;
    }
    const model = this.resolvedModel || this.input.model || '';
    for (const event of claudeResultEvents(frame, model, this.turnText)) {
      this.emitToTurn(event);
    }
    this.turnActive = false;
    this.awaitingResume = false;
    this.pending.clear();
  }

  private emitToTurn(event: HarnessStreamEvent): void {
    if (!this.turnActive) {
      return;
    }
    if (event.type === 'text-delta') {
      this.turnText += event.text;
    }
    this.queue.push(event);
  }

  private handleExit(code: number): void {
    this.exited = true;
    const detail = `Claude CLI exited unexpectedly (${code})${this.stderrSuffix()}`;
    this.exitMessage = detail;
    if (this.initReject !== null) {
      this.initReject(new Error(detail));
      this.initReject = null;
      this.initResolve = null;
    }
    if (this.closed) {
      return;
    }
    if (this.turnActive || this.awaitingResume) {
      this.queue.push({ type: 'run.failed', code: 'claude_exit', message: detail });
      this.turnActive = false;
      this.awaitingResume = false;
      this.pending.clear();
    }
  }

  async *runTurn(request: HarnessTurnRequest): AsyncIterable<HarnessStreamEvent> {
    if (this.closed) {
      throw new Error('Claude session is closed');
    }
    if (!this.initialized) {
      await this.initialize();
    }
    if (this.exited) {
      yield {
        type: 'run.failed',
        code: 'claude_exit',
        message: this.exitMessage || 'Claude CLI is not running',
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
        throw new Error(`No pending Claude permission request: ${askId}`);
      }
      await this.respondPermission(askId, resumeReply(request.resume));
      return;
    }
    if (request.input === null) {
      throw new Error('Claude turn requires input or a resume answer');
    }
    if (this.turnActive) {
      throw new Error(
        this.awaitingResume
          ? 'Claude session is waiting for permission resolution'
          : 'Claude session already has an active turn',
      );
    }
    this.beginTurn();
    this.child?.writeLine({
      type: 'user',
      message: { role: 'user', content: [{ type: 'text', text: request.input.text }] },
      parent_tool_use_id: null,
      session_id: this.sessionId ?? '',
    });
  }

  private beginTurn(): void {
    this.queue.clear();
    this.pending.clear();
    this.toolNames.clear();
    this.requestedTools.clear();
    this.processedAssistants.clear();
    this.streamBlocks.clear();
    this.streamedText = false;
    this.streamedThinking = false;
    this.turnText = '';
    this.turnActive = true;
    this.awaitingResume = false;
  }

  async respondPermission(requestId: string, reply: HarnessPermissionReply): Promise<void> {
    const pending = this.pending.get(requestId);
    if (pending === undefined) {
      throw new Error(`No pending Claude permission request: ${requestId}`);
    }
    this.pending.delete(requestId);
    const toolUseId = pending.toolUseId;
    let response: Record<string, unknown>;
    if (pending.kind === 'elicitation') {
      response = reply.approved
        ? {
            action: 'accept',
            content: claudeElicitationContent(pending.requestedSchema ?? {}, reply.payload, reply),
          }
        : { action: 'decline' };
    } else if (pending.kind === 'ask_user_question') {
      response = reply.approved
        ? {
            behavior: 'allow',
            updatedInput: {
              ...(isRecord(pending.input) ? pending.input : {}),
              answers: claudeAskUserQuestionAnswers(pending.questions ?? [], reply.payload),
            },
          }
        : { behavior: 'deny', message: reply.note?.trim() || 'User declined to answer' };
    } else {
      const payload = isRecord(reply.payload) ? reply.payload : {};
      const updatedPermissions =
        reply.approved && payload.scope === 'always' && Array.isArray(pending.permissionSuggestions)
          ? pending.permissionSuggestions
          : undefined;
      response = reply.approved
        ? {
            behavior: 'allow',
            updatedInput: isRecord(pending.input) ? pending.input : {},
            ...(updatedPermissions === undefined ? {} : { updatedPermissions }),
          }
        : { behavior: 'deny', message: reply.note?.trim() || 'Permission denied' };
    }
    this.child?.writeLine({
      type: 'control_response',
      response: {
        subtype: 'success',
        request_id: pending.nativeRequestId,
        response: { ...response, ...(toolUseId === undefined ? {} : { toolUseID: toolUseId }) },
      },
    });
    this.awaitingResume = this.pending.size > 0;
  }

  async cancel(reason: string): Promise<void> {
    if (this.closed) {
      return;
    }
    const hadPending = this.pending.size > 0;
    for (const pending of this.pending.values()) {
      this.child?.writeLine({
        type: 'control_response',
        response: {
          subtype: 'success',
          request_id: pending.nativeRequestId,
          response: {
            behavior: 'deny',
            message: `Cancelled: ${reason}`,
            ...(pending.toolUseId === undefined ? {} : { toolUseID: pending.toolUseId }),
          },
        },
      });
    }
    this.pending.clear();
    if (this.turnActive || this.awaitingResume || hadPending) {
      this.child?.writeLine({
        type: 'control_request',
        request_id: randomRequestId('harnesys-interrupt'),
        request: { subtype: 'interrupt' },
      });
    }
    const activeSegment = this.segmentActive && this.turnActive;
    this.turnActive = false;
    this.awaitingResume = false;
    if (activeSegment) {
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
    this.queue.close();
    const child = this.child;
    this.child = null;
    if (child !== null) {
      await child.terminate();
    }
  }
}
