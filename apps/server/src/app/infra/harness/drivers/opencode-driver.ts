// biome-ignore-all lint/style/noExcessiveLinesPerFile: OpenCode server lifecycle, SSE mapping and permission transport live together
// biome-ignore-all lint/complexity/noExcessiveCognitiveComplexity: protocol event switch and session lifecycle are intentionally flat
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HarnessResumeAnswer, HarnessStreamEvent } from 'harnesys';
import {
  buildOpencodeEnv,
  copyOpencodeConfigFiles,
  seedOpencodeCredentials,
} from '../../eval/drivers/opencode-isolation.ts';
import type {
  HarnessDriver,
  HarnessDriverSession,
  HarnessEnvironment,
  HarnessModelInfo,
  HarnessProbeResult,
  HarnessSessionInput,
  HarnessTurnRequest,
} from '../driver.ts';
import { builtinToolPolicyFromOptions } from '../mcp-tool-scopes.ts';

interface OpencodeSessionInfo {
  id: string;
  title?: string;
  agent?: string;
  model?: { providerID: string; id: string; variant?: string };
  [key: string]: unknown;
}

interface OpencodeEventFrame {
  type: string;
  data?: Record<string, unknown>;
}

interface PendingPermission {
  kind: 'permission' | 'form';
  requestId: string;
  action?: string;
  formId?: string;
  formSessionID?: string;
  fields?: Array<Record<string, unknown>>;
}

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function permissionToolNameOf(prompt: string): string | undefined {
  const match = prompt.match(/^allow (?:tool:)?([A-Za-z0-9_.:-]+)\??$/);
  return match?.[1];
}

function formOptionsOf(fields: readonly Record<string, unknown>[]): Array<{
  id: string;
  label: string;
}> {
  for (const field of fields) {
    const rawOptions = Array.isArray(field.options) ? field.options : [];
    const options: Array<{ id: string; label: string }> = [];
    for (const item of rawOptions) {
      const raw = recordOf(item);
      if (raw === undefined) {
        continue;
      }
      let value: string | undefined;
      if (typeof raw.value === 'string') {
        value = raw.value;
      } else if (typeof raw.id === 'string') {
        value = raw.id;
      }
      if (value === undefined) {
        continue;
      }
      const label = typeof raw.label === 'string' ? raw.label : value;
      options.push({ id: value, label });
    }
    if (options.length > 0) {
      return options;
    }
  }
  return [];
}

function isPermissionFormFields(fields: readonly Record<string, unknown>[]): boolean {
  if (fields.length !== 1) {
    return false;
  }
  const field = fields[0];
  return field?.key === 'approved' && field.type === 'boolean';
}

function stringAnswerOf(record: Record<string, unknown>): string {
  const optionIds = Array.isArray(record.optionIds)
    ? record.optionIds.filter((entry): entry is string => typeof entry === 'string')
    : [];
  if (optionIds.length > 0) {
    return optionIds[0] ?? '';
  }
  return typeof record.text === 'string' ? record.text : '';
}

function formAnswerOf(
  fields: readonly Record<string, unknown>[],
  payload: unknown,
): Record<string, unknown> {
  const record = recordOf(payload) ?? {};
  if (fields.length === 0) {
    if (Array.isArray(record.optionIds) || typeof record.text === 'string') {
      return { answer: stringAnswerOf(record) };
    }
    return record;
  }
  const answer: Record<string, unknown> = {};
  for (const field of fields) {
    const key = typeof field.key === 'string' ? field.key : undefined;
    if (key === undefined) {
      continue;
    }
    if (Object.hasOwn(record, key)) {
      answer[key] = record[key];
      continue;
    }
    const type = typeof field.type === 'string' ? field.type : 'string';
    if (type === 'boolean') {
      answer[key] = typeof record.approved === 'boolean' ? record.approved : true;
      continue;
    }
    if (type === 'multiselect') {
      let optionIds: unknown[] = [];
      if (Array.isArray(record.optionIds)) {
        optionIds = record.optionIds;
      } else if (typeof record.text === 'string' && record.text.length > 0) {
        optionIds = [record.text];
      }
      answer[key] = optionIds;
      continue;
    }
    if (type === 'number' || type === 'integer') {
      let raw = 0;
      if (typeof record.text === 'string' && record.text.trim() !== '') {
        raw = Number(record.text);
      } else if (typeof record.approved === 'boolean') {
        raw = Number(record.approved);
      }
      answer[key] = Number.isFinite(raw) ? raw : 0;
      continue;
    }
    answer[key] = stringAnswerOf(record);
  }
  return answer;
}

interface OpencodePermissionRule {
  action: string;
  resource: string;
  effect: 'allow' | 'deny';
}

const OPENCODE_BUILTIN_ACTIONS = [
  'read',
  'edit',
  'glob',
  'grep',
  'shell',
  'subagent',
  'skill',
  'question',
  'webfetch',
  'websearch',
  'generate_image',
  'external_directory',
  'execute',
] as const;

function opencodePermissionsRules(
  input: HarnessSessionInput,
): OpencodePermissionRule[] | undefined {
  const policy = builtinToolPolicyFromOptions(input.options);
  if (policy.mode === 'default') {
    return undefined;
  }
  const selected =
    policy.mode === 'selected'
      ? new Set(
          policy.tools.filter((action) =>
            (OPENCODE_BUILTIN_ACTIONS as readonly string[]).includes(action),
          ),
        )
      : new Set<string>();
  // Only narrow built-in actions; other OpenCode MCP servers and custom actions stay untouched.
  return OPENCODE_BUILTIN_ACTIONS.filter((action) => !selected.has(action)).map((action) => ({
    action,
    resource: '*',
    effect: 'deny' as const,
  }));
}

class AsyncQueue<T> implements AsyncIterable<T> {
  private readonly items: T[] = [];
  private readonly waiters: Array<(result: IteratorResult<T>) => void> = [];
  private closed = false;

  push(item: T): void {
    const waiter = this.waiters.shift();
    if (waiter !== undefined) {
      waiter({ value: item, done: false });
      return;
    }
    this.items.push(item);
  }

  close(): void {
    this.closed = true;
    for (const waiter of this.waiters.splice(0)) {
      waiter({ value: undefined as never, done: true });
    }
  }

  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: () => {
        const item = this.items.shift();
        if (item !== undefined) {
          return Promise.resolve({ value: item, done: false });
        }
        if (this.closed) {
          return Promise.resolve({ value: undefined as never, done: true });
        }
        return new Promise<IteratorResult<T>>((resolve) => {
          this.waiters.push(resolve);
        });
      },
      return: () => {
        this.close();
        return Promise.resolve({ value: undefined as never, done: true });
      },
    };
  }
}

function parseModelRef(
  raw: string | undefined,
  effort?: string,
): { providerID: string; id: string; variant?: string } | null {
  if (raw === undefined || raw.trim().length === 0) {
    return null;
  }
  const [baseRaw, variantRaw] = raw.split('#', 2);
  const base = (baseRaw ?? raw).trim();
  const slash = base.indexOf('/');
  if (slash <= 0 || slash >= base.length - 1) {
    return null;
  }
  const providerID = base.slice(0, slash);
  const id = base.slice(slash + 1);
  const explicit = effort?.trim();
  const variant = explicit !== undefined && explicit.length > 0 ? explicit : variantRaw?.trim();
  return {
    providerID,
    id,
    ...(variant !== undefined && variant.length > 0 && variant !== 'default' ? { variant } : {}),
  };
}

function basicAuth(password: string): string {
  return `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}`;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string') {
      return message;
    }
  }
  return String(error);
}

function contentText(content: unknown): string {
  if (typeof content === 'string') {
    return content;
  }
  if (!Array.isArray(content)) {
    return '';
  }
  const parts: string[] = [];
  for (const item of content) {
    if (typeof item === 'string') {
      parts.push(item);
    } else if (typeof item === 'object' && item !== null) {
      const rec = item as Record<string, unknown>;
      if (typeof rec.text === 'string') {
        parts.push(rec.text);
      } else if (typeof rec.content === 'string') {
        parts.push(rec.content);
      } else if (typeof rec.content === 'object' && rec.content !== null) {
        const text = (rec.content as { text?: unknown }).text;
        if (typeof text === 'string') {
          parts.push(text);
        }
      }
    }
  }
  return parts.join('\n');
}

function tokenUsage(raw: unknown, costRaw: unknown, model = ''): HarnessStreamEvent | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const tokens = raw as Record<string, unknown>;
  const cache = (tokens.cache ?? {}) as Record<string, unknown>;
  const num = (value: unknown): number =>
    typeof value === 'number' && Number.isFinite(value) ? value : 0;
  const input = num(tokens.input);
  const output = num(tokens.output);
  const reasoning = num(tokens.reasoning);
  const cacheRead = num(cache.read);
  const cacheWrite = num(cache.write);
  const cost = typeof costRaw === 'number' && Number.isFinite(costRaw) ? costRaw : undefined;
  return {
    type: 'model.usage',
    usage: {
      model,
      promptTokens: input,
      generatedTokens: output,
      reasoningTokens: reasoning,
      cacheReadTokens: cacheRead,
      cacheWriteTokens: cacheWrite,
      ...(cost === undefined ? {} : { providerCostUsd: cost }),
    },
    ...(cost === undefined ? {} : { costUsd: cost, pricingSource: 'provider' as const }),
  };
}

class OpencodeDriverSession implements HarnessDriverSession {
  readonly driverId = 'opencode';
  nativeSessionId: string | null = null;
  private readonly password = randomBytes(24).toString('base64url');
  private readonly pending = new Map<string, PendingPermission>();
  private readonly toolNames = new Map<string, string>();
  private proc: ReturnType<typeof Bun.spawn> | null = null;
  private baseUrl: string | null = null;
  private sseAbort: AbortController | null = null;
  private sseTask: Promise<void> | null = null;
  private sseReadyResolve: (() => void) | null = null;
  private sseReady = false;
  private closed = false;
  private currentEvents: AsyncQueue<HarnessStreamEvent> | null = null;
  private currentTurnText = '';
  private usageModel = '';
  private currentTurnAssistantIds = new Set<string>();
  private currentTurnReasoningAssistantIds = new Set<string>();
  private currentTurnToolInputDeltas = new Set<string>();
  private turnActive = false;

  constructor(
    private readonly input: HarnessSessionInput,
    private readonly binary: string,
  ) {
    this.usageModel = this.input.model?.split('#', 1)[0]?.trim() ?? '';
  }

  async initialize(): Promise<void> {
    await this.startServer();
    const existing =
      this.input.resumeNativeSessionId === undefined
        ? null
        : await this.getSession(this.input.resumeNativeSessionId).catch(() => null);
    if (existing !== null) {
      this.nativeSessionId = existing.id;
      await this.applySessionSettings(existing.id, true);
    } else {
      const model = parseModelRef(this.input.model, this.input.effort);
      const permissions = opencodePermissionsRules(this.input);
      const created = await this.request<{ data: OpencodeSessionInfo }>('/api/session', {
        method: 'POST',
        body: JSON.stringify({
          title: `Harnesys ${this.input.agentId}`,
          agent: this.input.mode ?? 'build',
          ...(model === null ? {} : { model }),
          ...(permissions === undefined || permissions.length === 0 ? {} : { permissions }),
          location: { directory: this.input.cwd || '.' },
        }),
      });
      this.nativeSessionId = created.data.id;
      await this.applySessionSettings(this.nativeSessionId, false);
    }
    this.startEventStream();
    await this.waitForEventStream();
  }

  private async waitForEventStream(): Promise<void> {
    if (this.sseReady) {
      return;
    }
    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) {
          return;
        }
        settled = true;
        this.sseReadyResolve = null;
        resolve();
      };
      this.sseReadyResolve = finish;
      const timer = setTimeout(finish, 10_000);
      timer.unref?.();
      const wrapped = () => {
        clearTimeout(timer);
        finish();
      };
      this.sseReadyResolve = wrapped;
    });
  }

  private async applySessionSettings(sessionId: string, existing: boolean): Promise<void> {
    if (this.input.instructions.trim().length > 0) {
      await this.request(
        `/api/experimental/session/${encodeURIComponent(sessionId)}/instructions/entries/harnesys`,
        {
          method: 'PUT',
          body: JSON.stringify({ value: this.input.instructions }),
        },
      ).catch(() => undefined);
    }
    const mode = this.input.mode?.trim();
    if (mode !== undefined && mode.length > 0) {
      await this.request(`/api/session/${encodeURIComponent(sessionId)}/agent`, {
        method: 'POST',
        body: JSON.stringify({ agent: mode }),
      });
    }
    const model = parseModelRef(this.input.model, this.input.effort);
    if (model !== null) {
      await this.request(`/api/session/${encodeURIComponent(sessionId)}/model`, {
        method: 'POST',
        body: JSON.stringify({ model }),
      });
    }
    const permissions = opencodePermissionsRules(this.input);
    if (existing) {
      await this.request(`/api/session/${encodeURIComponent(sessionId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ permissions: permissions ?? null }),
      });
    }
  }

  private async getSession(sessionId: string): Promise<OpencodeSessionInfo> {
    const result = await this.request<{ data: OpencodeSessionInfo }>(
      `/api/session/${encodeURIComponent(sessionId)}`,
    );
    return result.data;
  }

  private async startServer(): Promise<void> {
    if (this.baseUrl !== null) {
      return;
    }
    const binary = this.binary;
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env)) {
      if (value !== undefined) {
        env[key] = value;
      }
    }
    Object.assign(env, this.input.env);
    env.OPENCODE_PASSWORD = this.password;
    env.OPENCODE_DISABLE_AUTOUPDATE = '1';
    const proc = Bun.spawn([binary, 'serve', '--hostname', '127.0.0.1', '--port', '0'], {
      cwd: this.input.cwd || process.cwd(),
      env,
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
    });
    this.proc = proc;
    const url = await new Promise<string>((resolve, reject) => {
      let buffer = '';
      const timer = setTimeout(() => {
        reject(new Error('OpenCode server startup timed out after 30s'));
      }, 30_000);
      const reader = (proc.stdout as ReadableStream<Uint8Array>).getReader();
      const decoder = new TextDecoder();
      const finish = (value: string | Error) => {
        clearTimeout(timer);
        try {
          void reader.cancel();
        } catch {}
        if (value instanceof Error) {
          reject(value);
        } else {
          resolve(value);
        }
      };
      const pump = async () => {
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) {
              finish(new Error('OpenCode server exited during startup'));
              return;
            }
            buffer = (buffer + decoder.decode(value, { stream: true })).slice(-8192);
            const match = buffer.match(/server listening on (http:\/\/127\.0\.0\.1:\d+)/);
            if (match?.[1] !== undefined) {
              finish(match[1]);
              return;
            }
          }
        } catch (error) {
          finish(error instanceof Error ? error : new Error(String(error)));
        }
      };
      void pump();
      proc.exited.then((code) => {
        finish(new Error(`OpenCode server exited during startup (${code})`));
      });
    }).catch((error: unknown) => {
      void proc.kill();
      throw error;
    });
    this.baseUrl = url;
    await this.request('/api/info');
  }

  private async request<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
    if (this.baseUrl === null) {
      throw new Error('OpenCode server is not started');
    }
    const headers = new Headers(init.headers);
    headers.set('Authorization', basicAuth(this.password));
    if (init.body !== undefined && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    const response = await fetch(`${this.baseUrl}${path}`, { ...init, headers });
    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new Error(
        `OpenCode ${init.method ?? 'GET'} ${path} failed (${response.status}): ${body.slice(0, 300)}`,
      );
    }
    if (response.status === 204) {
      return undefined as T;
    }
    const text = await response.text();
    if (text.trim().length === 0) {
      return undefined as T;
    }
    return JSON.parse(text) as T;
  }

  private startEventStream(): void {
    if (this.baseUrl === null || this.sseTask !== null) {
      return;
    }
    this.sseAbort = new AbortController();
    this.sseTask = this.consumeEvents(this.sseAbort.signal);
  }

  private async consumeEvents(signal: AbortSignal): Promise<void> {
    while (!this.closed && !signal.aborted) {
      try {
        await this.consumeEventsOnce(signal);
      } catch (error) {
        if (this.closed || signal.aborted) {
          return;
        }
        this.emitToTurn({
          type: 'run.notice',
          code: 'event_stream_error',
          message: `OpenCode event stream error: ${errorMessage(error)}`,
        });
      }
      if (this.closed || signal.aborted) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }

  private async consumeEventsOnce(signal: AbortSignal): Promise<void> {
    if (this.baseUrl === null) {
      return;
    }
    const response = await fetch(`${this.baseUrl}/api/event`, {
      headers: { Authorization: basicAuth(this.password), Accept: 'text/event-stream' },
      signal,
    });
    if (!response.ok || response.body === null) {
      throw new Error(`OpenCode event stream failed (${response.status})`);
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        return;
      }
      buffer += decoder.decode(value, { stream: true });
      let boundary = buffer.indexOf('\n\n');
      while (boundary !== -1) {
        const frame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        boundary = buffer.indexOf('\n\n');
        const dataLines = frame
          .split(/\r?\n/)
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trimStart());
        if (dataLines.length === 0) {
          continue;
        }
        try {
          const parsed = JSON.parse(dataLines.join('\n')) as OpencodeEventFrame;
          if (parsed.type === 'server.connected') {
            this.sseReady = true;
            this.sseReadyResolve?.();
          }
          this.observeEvent(parsed);
        } catch {}
      }
    }
  }

  private emitToTurn(event: HarnessStreamEvent): void {
    if (this.turnActive) {
      this.currentEvents?.push(event);
    }
  }

  private observeEvent(frame: OpencodeEventFrame): void {
    const data = frame.data ?? {};
    const sessionID = typeof data.sessionID === 'string' ? data.sessionID : undefined;
    if (frame.type === 'permission.asked') {
      const id = typeof data.id === 'string' ? data.id : undefined;
      if (id === undefined || (sessionID !== undefined && sessionID !== this.nativeSessionId)) {
        return;
      }
      this.pending.set(id, { kind: 'permission', requestId: id });
      const action = typeof data.action === 'string' ? data.action : 'permission';
      const resources = Array.isArray(data.resources)
        ? data.resources.filter((item): item is string => typeof item === 'string')
        : [];
      if (this.turnActive) {
        this.currentEvents?.push({
          type: 'ask',
          askId: id,
          schema: { type: 'object' },
          source: 'permission',
          prompt: `${action}${resources.length > 0 ? `: ${resources.join(', ')}` : ''}`,
          tool: { name: action, input: { resources }, toolCallId: id },
        });
        // End this stream segment at the ask. The session and SSE stream stay alive;
        // the next runTurn replies and continues reading the same live stream.
        this.finishTurnSegment();
      }
      return;
    }
    if (frame.type === 'form.created') {
      const form = (data.form ?? {}) as Record<string, unknown>;
      const id = typeof form.id === 'string' ? form.id : undefined;
      const formSessionID = typeof form.sessionID === 'string' ? form.sessionID : undefined;
      // MCP elicitation forms use the OpenCode-wide `global` session; they are
      // still initiated by this harness process while its turn is active.
      if (
        id === undefined ||
        (formSessionID !== this.nativeSessionId && formSessionID !== 'global')
      ) {
        return;
      }
      const fields = (Array.isArray(form.fields) ? form.fields : [])
        .map((entry) => recordOf(entry))
        .filter((entry): entry is Record<string, unknown> => entry !== undefined);
      const metadata = recordOf(form.metadata) ?? {};
      const title = typeof form.title === 'string' ? form.title : 'Question';
      const prompt =
        typeof metadata.message === 'string' && metadata.message.trim() !== ''
          ? metadata.message
          : title;
      const permission = isPermissionFormFields(fields);
      const options = permission ? [] : formOptionsOf(fields);
      const multi = fields.some((field) => field.type === 'multiselect');
      this.pending.set(id, {
        kind: 'form',
        requestId: id,
        formId: id,
        ...(formSessionID === undefined ? {} : { formSessionID }),
        fields,
      });
      if (this.turnActive) {
        this.currentEvents?.push({
          type: 'ask',
          askId: id,
          schema: {
            type: 'object',
            ...(options.length > 0 ? { options } : {}),
            ...(multi ? { multi: true } : {}),
          },
          source: permission ? 'permission' : 'ask_user',
          prompt,
          ...(permission
            ? {
                tool: {
                  name: permissionToolNameOf(prompt) ?? 'harnesys',
                  input: {},
                  toolCallId: id,
                },
              }
            : {}),
        });
        this.finishTurnSegment();
      }
      return;
    }
    if (
      frame.type === 'permission.replied' ||
      frame.type === 'form.replied' ||
      frame.type === 'form.cancelled'
    ) {
      const rawId = typeof data.requestID === 'string' ? data.requestID : data.id;
      const id = typeof rawId === 'string' ? rawId : undefined;
      if (id !== undefined) {
        this.pending.delete(id);
      }
    }
    if (sessionID !== undefined && sessionID !== this.nativeSessionId) {
      return;
    }
    if (frame.type === 'session.model.selected') {
      const model = data.model;
      if (typeof model === 'object' && model !== null) {
        const rec = model as Record<string, unknown>;
        const provider = typeof rec.providerID === 'string' ? rec.providerID : '';
        const id = typeof rec.id === 'string' ? rec.id : '';
        if (provider.length > 0 && id.length > 0) {
          this.usageModel = `${provider}/${id}`;
        }
      }
      return;
    }
    if (!this.turnActive) {
      return;
    }
    switch (frame.type) {
      case 'session.text.delta': {
        const delta = typeof data.delta === 'string' ? data.delta : '';
        if (delta.length === 0) {
          return;
        }
        const assistantMessageID =
          typeof data.assistantMessageID === 'string' ? data.assistantMessageID : '';
        if (assistantMessageID) {
          this.currentTurnAssistantIds.add(assistantMessageID);
        }
        this.currentTurnText += delta;
        this.emitToTurn({
          type: 'text-delta',
          text: delta,
          ...(assistantMessageID ? { id: assistantMessageID } : {}),
        });
        return;
      }
      case 'session.reasoning.delta': {
        const delta = typeof data.delta === 'string' ? data.delta : '';
        if (delta.length > 0) {
          const assistantMessageID =
            typeof data.assistantMessageID === 'string' ? data.assistantMessageID : '';
          if (assistantMessageID) {
            this.currentTurnReasoningAssistantIds.add(assistantMessageID);
          }
          this.emitToTurn({ type: 'reasoning-delta', text: delta });
        }
        return;
      }
      case 'session.reasoning.ended': {
        const id = typeof data.assistantMessageID === 'string' ? data.assistantMessageID : '';
        const text = typeof data.text === 'string' ? data.text : '';
        if (text.length > 0 && (!id || !this.currentTurnReasoningAssistantIds.has(id))) {
          if (id) {
            this.currentTurnReasoningAssistantIds.add(id);
          }
          this.emitToTurn({ type: 'reasoning-delta', text });
        }
        return;
      }
      case 'session.text.ended': {
        const id = typeof data.assistantMessageID === 'string' ? data.assistantMessageID : '';
        const text = typeof data.text === 'string' ? data.text : '';
        if (text.length > 0 && (!id || !this.currentTurnAssistantIds.has(id))) {
          if (id) {
            this.currentTurnAssistantIds.add(id);
          }
          this.currentTurnText += text;
          this.emitToTurn({
            type: 'text-delta',
            text,
            ...(id ? { id } : {}),
          });
        }
        return;
      }
      case 'session.tool.input.started': {
        const id = typeof data.id === 'string' ? data.id : undefined;
        const name = typeof data.name === 'string' ? data.name : 'tool';
        if (id === undefined) {
          return;
        }
        this.toolNames.set(id, name);
        this.emitToTurn({ type: 'tool', phase: 'streaming', toolCallId: id, name, delta: '' });
        return;
      }
      case 'session.tool.input.delta': {
        const id = typeof data.id === 'string' ? data.id : undefined;
        const delta = typeof data.delta === 'string' ? data.delta : '';
        if (id !== undefined && delta.length > 0) {
          this.currentTurnToolInputDeltas.add(id);
          this.emitToTurn({
            type: 'tool',
            phase: 'streaming',
            toolCallId: id,
            name: this.toolNames.get(id) ?? 'tool',
            delta,
          });
        }
        return;
      }
      case 'session.tool.input.ended': {
        const id = typeof data.id === 'string' ? data.id : undefined;
        const text = typeof data.text === 'string' ? data.text : '';
        if (id !== undefined && text.length > 0 && !this.currentTurnToolInputDeltas.has(id)) {
          this.currentTurnToolInputDeltas.add(id);
          this.emitToTurn({
            type: 'tool',
            phase: 'streaming',
            toolCallId: id,
            name: this.toolNames.get(id) ?? 'tool',
            delta: text,
          });
        }
        return;
      }
      case 'session.tool.called': {
        const id = typeof data.id === 'string' ? data.id : undefined;
        if (id === undefined) {
          return;
        }
        this.emitToTurn({
          type: 'tool',
          phase: 'requested',
          toolCallId: id,
          name: this.toolNames.get(id) ?? 'tool',
          input: data.input,
        });
        return;
      }
      case 'session.tool.success': {
        const id = typeof data.id === 'string' ? data.id : undefined;
        if (id === undefined) {
          return;
        }
        this.emitToTurn({
          type: 'tool',
          phase: 'completed',
          toolCallId: id,
          name: this.toolNames.get(id) ?? 'tool',
          output: { content: data.content, metadata: data.metadata },
        });
        this.toolNames.delete(id);
        return;
      }
      case 'session.tool.failed': {
        const id = typeof data.id === 'string' ? data.id : undefined;
        if (id === undefined) {
          return;
        }
        const error = (data.error ?? {}) as Record<string, unknown>;
        this.emitToTurn({
          type: 'tool',
          phase: 'failed',
          toolCallId: id,
          name: this.toolNames.get(id) ?? 'tool',
          output: contentText(data.content) || undefined,
          message: typeof error.message === 'string' ? error.message : 'tool failed',
        });
        this.toolNames.delete(id);
        return;
      }
      case 'session.step.ended': {
        const usage = tokenUsage(data.tokens, data.cost, this.usageModel);
        if (usage !== null) {
          this.emitToTurn(usage);
        }
        return;
      }
      case 'session.retry.scheduled': {
        const error = (data.error ?? {}) as Record<string, unknown>;
        const attempt = typeof data.attempt === 'number' ? data.attempt : 1;
        const at = typeof data.at === 'number' ? data.at : undefined;
        const delayMs = at === undefined ? 1000 : Math.max(0, at - Date.now());
        this.emitToTurn({
          type: 'model.retry',
          attempt,
          maxRetries: 6,
          delayMs,
          message: typeof error.message === 'string' ? error.message : 'OpenCode retry',
        });
        return;
      }
      case 'session.execution.succeeded': {
        this.emitToTurn({ type: 'run.completed', text: this.currentTurnText || undefined });
        this.completeTurnSegment();
        return;
      }
      case 'session.execution.failed': {
        const error = (data.error ?? {}) as Record<string, unknown>;
        this.emitToTurn({
          type: 'run.failed',
          code: typeof error.type === 'string' ? error.type : 'opencode_failed',
          message: typeof error.message === 'string' ? error.message : 'OpenCode execution failed',
        });
        this.completeTurnSegment();
        return;
      }
      case 'session.execution.interrupted': {
        const reason =
          typeof data.reason === 'string' && data.reason.length > 0 ? data.reason : 'cancelled';
        this.emitToTurn({ type: 'run.cancelled', reason });
        this.completeTurnSegment();
        return;
      }
      default:
        return;
    }
  }

  private finishTurnSegment(): void {
    this.turnActive = false;
    this.currentEvents?.close();
  }

  private completeTurnSegment(): void {
    this.turnActive = false;
    this.currentEvents?.close();
  }

  async *runTurn(request: HarnessTurnRequest): AsyncIterable<HarnessStreamEvent> {
    if (this.closed) {
      throw new Error('OpenCode session is closed');
    }
    if (this.turnActive) {
      throw new Error('OpenCode session already has an active turn');
    }
    if (this.nativeSessionId === null) {
      await this.initialize();
    }
    const sessionId = this.nativeSessionId;
    if (sessionId === null) {
      throw new Error('OpenCode session is not initialized');
    }
    const queue = new AsyncQueue<HarnessStreamEvent>();
    this.currentEvents = queue;
    this.currentTurnText = '';
    this.currentTurnAssistantIds = new Set();
    this.currentTurnReasoningAssistantIds = new Set();
    this.currentTurnToolInputDeltas = new Set();
    this.turnActive = true;
    try {
      if (request.resume !== undefined && request.resume !== null) {
        const pending = this.pending.get(request.resume.askId);
        if (pending === undefined) {
          throw new Error(`No pending OpenCode permission request: ${request.resume.askId}`);
        }
        await this.replyPending(sessionId, pending, request.resume);
      } else if (request.input !== null) {
        await this.request(`/api/session/${encodeURIComponent(sessionId)}/prompt`, {
          method: 'POST',
          body: JSON.stringify({
            text: request.input.text,
            files: request.input.attachments
              ?.filter((attachment) => attachment.path.length > 0)
              .map((attachment) => ({
                uri: `file://${attachment.path}`,
                name: attachment.name,
              })),
          }),
        });
      } else {
        throw new Error('OpenCode turn requires input or resume answer');
      }
    } catch (error) {
      this.turnActive = false;
      this.currentEvents = null;
      queue.close();
      throw error;
    }
    const onAbort = (): void => {
      void this.cancel(String(request.signal?.reason ?? 'cancelled')).catch(() => undefined);
    };
    if (request.signal?.aborted) {
      await this.cancel('cancelled');
    } else {
      request.signal?.addEventListener('abort', onAbort, { once: true });
    }
    try {
      for await (const event of queue) {
        yield event;
        if (event.type === 'ask') {
          return;
        }
      }
    } finally {
      request.signal?.removeEventListener('abort', onAbort);
      if (this.currentEvents === queue) {
        this.currentEvents = null;
      }
      if (this.turnActive) {
        this.turnActive = false;
      }
    }
  }

  private async replyPending(
    sessionId: string,
    pending: PendingPermission,
    resume: HarnessResumeAnswer,
  ): Promise<void> {
    const approved = resume.rejected !== true && this.isApprovedPayload(resume.payload);
    if (pending.kind === 'form') {
      const formSessionId = pending.formSessionID ?? sessionId;
      if (approved) {
        await this.request(
          `/api/session/${encodeURIComponent(formSessionId)}/form/${encodeURIComponent(pending.formId ?? pending.requestId)}/reply`,
          {
            method: 'POST',
            body: JSON.stringify({
              answer: formAnswerOf(pending.fields ?? [], resume.payload),
            }),
          },
        );
      } else {
        await this.request(
          `/api/session/${encodeURIComponent(formSessionId)}/form/${encodeURIComponent(pending.formId ?? pending.requestId)}`,
          { method: 'DELETE' },
        ).catch(() => undefined);
      }
    } else {
      await this.request(
        `/api/session/${encodeURIComponent(sessionId)}/permission/${encodeURIComponent(pending.requestId)}/reply`,
        {
          method: 'POST',
          body: JSON.stringify({
            decision: approved ? 'once' : 'reject',
            ...(approved || resume.note === undefined ? {} : { message: resume.note }),
          }),
        },
      );
    }
    this.pending.delete(pending.requestId);
  }

  private isApprovedPayload(payload: unknown): boolean {
    if (payload === undefined || payload === null) {
      return true;
    }
    if (typeof payload === 'boolean') {
      return payload;
    }
    if (typeof payload === 'object') {
      const rec = payload as Record<string, unknown>;
      if (typeof rec.approved === 'boolean') {
        return rec.approved;
      }
      if (typeof rec.decision === 'string') {
        return rec.decision !== 'reject' && rec.decision !== 'deny';
      }
    }
    return true;
  }

  async respondPermission(
    requestId: string,
    reply: { approved: boolean; note?: string },
  ): Promise<void> {
    if (this.nativeSessionId === null) {
      throw new Error('OpenCode session is not initialized');
    }
    const pending = this.pending.get(requestId) ?? { kind: 'permission' as const, requestId };
    await this.replyPending(this.nativeSessionId, pending, {
      askId: requestId,
      payload: reply.approved,
      rejected: !reply.approved,
      ...(reply.note === undefined ? {} : { note: reply.note }),
    });
  }

  async cancel(reason: string): Promise<void> {
    if (this.nativeSessionId === null || this.baseUrl === null) {
      return;
    }
    await this.request(`/api/session/${encodeURIComponent(this.nativeSessionId)}/interrupt`, {
      method: 'POST',
    }).catch(() => undefined);
    if (this.turnActive) {
      this.emitToTurn({ type: 'run.cancelled', reason });
      this.completeTurnSegment();
    }
  }

  async close(): Promise<void> {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.turnActive = false;
    this.currentEvents?.close();
    this.sseAbort?.abort();
    await this.sseTask?.catch(() => undefined);
    if (this.proc !== null) {
      try {
        this.proc.kill();
      } catch {}
      await this.proc.exited.catch(() => undefined);
      this.proc = null;
    }
  }
}

export class OpencodeDriver implements HarnessDriver {
  readonly id = 'opencode';
  readonly label = 'OpenCode';

  constructor(
    private readonly binary = () => process.env.HARNESYS_OPENCODE_BINARY?.trim() || 'opencode',
  ) {}

  async probe(environment?: HarnessEnvironment): Promise<HarnessProbeResult> {
    const binary = environment?.binaryPath ?? this.binary();
    if (binary === null || Bun.which(binary) === null) {
      return { available: false, unavailableReason: 'binary_missing' };
    }
    try {
      const result = Bun.spawnSync([binary, '--version'], {
        stdout: 'pipe',
        stderr: 'pipe',
        timeout: 5000,
      });
      if (result.exitCode !== 0) {
        return { available: false, unavailableReason: 'failed' };
      }
      const version = result.stdout
        .toString()
        .trim()
        .replace(/^opencode\s+v?/, '');
      return { available: true, ...(version.length > 0 ? { installedVersion: version } : {}) };
    } catch {
      return { available: false, unavailableReason: 'failed' };
    }
  }

  async listModels(environment?: HarnessEnvironment): Promise<HarnessModelInfo[]> {
    const password = randomBytes(24).toString('base64url');
    const binary = environment?.binaryPath ?? this.binary();
    if (binary === null || Bun.which(binary) === null) {
      return [];
    }
    const root = mkdtempSync(join(tmpdir(), 'harnesys-opencode-models-'));
    const home = join(root, 'home');
    const configDir = join(home, '.config', 'opencode');
    const dataHome = join(home, '.local', 'share');
    const cacheDir = join(home, '.cache');
    const stateDir = join(home, '.local', 'state');
    const tmp = join(root, 'tmp');
    for (const dir of [
      root,
      home,
      configDir,
      join(dataHome, 'opencode'),
      cacheDir,
      stateDir,
      tmp,
    ]) {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
    let proc: ReturnType<typeof Bun.spawn> | null = null;
    try {
      const configCopy = copyOpencodeConfigFiles(configDir, cacheDir);
      const env = buildOpencodeEnv(
        home,
        {
          OPENCODE_CONFIG_DIR: configDir,
          XDG_DATA_HOME: dataHome,
          XDG_CACHE_HOME: cacheDir,
          XDG_STATE_HOME: stateDir,
          OPENCODE_DISABLE_AUTOUPDATE: '1',
          ...configCopy.configEnv,
        },
        configCopy.allowedEnvKeys,
        environment?.pathEnv,
      );
      seedOpencodeCredentials({
        paneDir: root,
        paneHome: home,
        env,
        ...(environment?.binaryPath === undefined || environment.binaryPath === null
          ? {}
          : { binaryPath: environment.binaryPath }),
        ...(environment?.pathEnv === undefined ? {} : { pathEnv: environment.pathEnv }),
      });
      env.OPENCODE_PASSWORD = password;
      proc = Bun.spawn([binary, 'serve', '--hostname', '127.0.0.1', '--port', '0'], {
        cwd: root,
        env,
        stdin: 'ignore',
        stdout: 'pipe',
        stderr: 'pipe',
      });
      const url = await waitForOpencodeServer(proc);
      if (url === null) {
        return [];
      }
      const data = await waitForOpencodeModels(url, password);
      if (data.length === 0) {
        return [];
      }
      const defaultId = await fetchOpencodeDefaultModelId(url, password);
      return mapOpencodeModelInfos(data, defaultId);
    } catch {
      return [];
    } finally {
      if (proc !== null) {
        try {
          proc.kill();
        } catch {}
        await proc.exited.catch(() => undefined);
      }
      rmSync(root, { recursive: true, force: true });
    }
  }

  private binaryFor(input: HarnessSessionInput): string {
    return input.binaryPath ?? this.binary();
  }

  async createSession(input: HarnessSessionInput): Promise<HarnessDriverSession> {
    const session = new OpencodeDriverSession(input, this.binaryFor(input));
    try {
      await session.initialize();
      return session;
    } catch (error) {
      await session.close();
      throw error;
    }
  }

  async resumeSession(
    input: HarnessSessionInput & { nativeSessionId: string },
  ): Promise<HarnessDriverSession> {
    const session = new OpencodeDriverSession(
      {
        ...input,
        resumeNativeSessionId: input.resumeNativeSessionId ?? input.nativeSessionId,
      },
      this.binaryFor(input),
    );
    try {
      await session.initialize();
      return session;
    } catch (error) {
      await session.close();
      throw error;
    }
  }
}

async function waitForOpencodeServer(proc: ReturnType<typeof Bun.spawn>): Promise<string | null> {
  return new Promise<string | null>((resolve) => {
    let buffer = '';
    const timer = setTimeout(() => resolve(null), 20_000);
    const reader = (proc.stdout as ReadableStream<Uint8Array>).getReader();
    const decoder = new TextDecoder();
    const finish = (value: string | null) => {
      clearTimeout(timer);
      void reader.cancel().catch(() => undefined);
      resolve(value);
    };
    const pump = async () => {
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) {
            finish(null);
            return;
          }
          buffer = (buffer + decoder.decode(value, { stream: true })).slice(-8192);
          const match = buffer.match(/server listening on (http:\/\/127\.0\.0\.1:\d+)/);
          if (match?.[1] !== undefined) {
            finish(match[1]);
            return;
          }
        }
      } catch {
        finish(null);
      }
    };
    void pump();
    proc.exited.then(() => finish(null));
  });
}

async function waitForOpencodeModels(
  url: string,
  password: string,
): Promise<Array<Record<string, unknown>>> {
  const deadline = Date.now() + 10_000;
  for (;;) {
    try {
      const response = await fetch(`${url}/api/model`, {
        headers: { Authorization: basicAuth(password) },
      });
      if (response.ok) {
        const body = (await response.json()) as { data?: unknown };
        if (Array.isArray(body.data) && body.data.length > 0) {
          return body.data.filter(
            (item): item is Record<string, unknown> =>
              typeof item === 'object' && item !== null && !Array.isArray(item),
          );
        }
      }
    } catch {}
    if (Date.now() >= deadline) {
      return [];
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

async function fetchOpencodeDefaultModelId(
  url: string,
  password: string,
): Promise<string | undefined> {
  try {
    const response = await fetch(`${url}/api/model/default`, {
      headers: { Authorization: basicAuth(password) },
    });
    if (!response.ok) {
      return undefined;
    }
    const body = (await response.json()) as { data?: unknown };
    if (typeof body.data !== 'object' || body.data === null) {
      return undefined;
    }
    const model = body.data as Record<string, unknown>;
    return modelRefIdOf(model.providerID, model.modelID ?? model.id);
  } catch {
    return undefined;
  }
}

function modelRefIdOf(providerRaw: unknown, modelRaw: unknown): string | undefined {
  const provider = typeof providerRaw === 'string' ? providerRaw : 'opencode';
  let model: string | undefined;
  if (typeof modelRaw === 'string') {
    model = modelRaw;
  } else if (typeof modelRaw === 'number') {
    model = String(modelRaw);
  }
  return model !== undefined && model.length > 0 ? `${provider}/${model}` : undefined;
}

export function mapOpencodeModelInfos(
  data: ReadonlyArray<Record<string, unknown>>,
  defaultModelId?: string,
): HarnessModelInfo[] {
  const models = new Map<string, HarnessModelInfo>();
  for (const item of data) {
    if (item.enabled === false) {
      continue;
    }
    const providerID = typeof item.providerID === 'string' ? item.providerID : 'opencode';
    let modelID: string | undefined;
    if (typeof item.modelID === 'string') {
      modelID = item.modelID;
    } else if (typeof item.id === 'string') {
      modelID = item.id;
    }
    if (modelID === undefined || modelID.length === 0) {
      continue;
    }
    const id = `${providerID}/${modelID}`;
    const variations = Array.isArray(item.variants) ? item.variants : [];
    const variantIds: string[] = [];
    for (const variant of variations) {
      let variantId: unknown;
      if (typeof variant === 'string') {
        variantId = variant;
      } else if (typeof variant === 'object' && variant !== null) {
        variantId = (variant as { id?: unknown }).id;
      }
      if (
        typeof variantId === 'string' &&
        variantId.length > 0 &&
        !variantIds.includes(variantId)
      ) {
        variantIds.push(variantId);
      }
    }
    const experimental =
      typeof item.experimental === 'object' && item.experimental !== null
        ? (item.experimental as Record<string, unknown>)
        : {};
    const defaultVariant =
      typeof experimental.defaultVariant === 'string' && experimental.defaultVariant.length > 0
        ? experimental.defaultVariant
        : undefined;
    const existing = models.get(id);
    if (existing !== undefined) {
      if (variantIds.length > 0) {
        existing.efforts = mergeUniqueStrings(existing.efforts ?? [], variantIds);
      }
      if (existing.defaultEffort === undefined && defaultVariant !== undefined) {
        existing.defaultEffort = defaultVariant;
      }
      continue;
    }
    const label = typeof item.name === 'string' && item.name.length > 0 ? item.name : id;
    models.set(id, {
      id,
      label,
      provider: providerID,
      model: modelID,
      ...(variantIds.length === 0 ? {} : { efforts: variantIds }),
      ...(defaultVariant === undefined ? {} : { defaultEffort: defaultVariant }),
      ...(defaultModelId !== undefined && defaultModelId === id ? { default: true } : {}),
    });
  }
  return [...models.values()];
}

function mergeUniqueStrings(base: readonly string[], extra: readonly string[]): string[] {
  const out = [...base];
  for (const value of extra) {
    if (!out.includes(value)) {
      out.push(value);
    }
  }
  return out;
}
