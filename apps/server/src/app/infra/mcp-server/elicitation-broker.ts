import { randomUUID } from 'node:crypto';
import { isJsonRpcId, isRecord, type McpJsonRpcId } from './mcp-protocol.types.ts';
import type { McpElicitationRequest, McpElicitationResponse } from './tool-host.types.ts';

interface PendingElicitation {
  tokenId: string;
  resolve: (response: McpElicitationResponse) => void;
}

interface ClientElicitationCapabilities {
  form: boolean;
}

const DEFAULT_ELICITATION_TIMEOUT_MS = 5 * 60_000;

function idKey(id: McpJsonRpcId): string {
  return `${typeof id}:${String(id)}`;
}

function parseElicitationCapabilities(params: unknown): ClientElicitationCapabilities {
  if (!isRecord(params) || !isRecord(params.capabilities)) {
    return { form: false };
  }
  const raw = params.capabilities.elicitation;
  if (raw === true) {
    return { form: true };
  }
  if (!isRecord(raw)) {
    return { form: false };
  }
  if (raw.form !== undefined) {
    return { form: raw.form !== false && raw.form !== null };
  }
  if (raw.url !== undefined) {
    return { form: false };
  }
  // 2025-06-18 clients declare `elicitation: {}` for form-mode requests.
  return { form: true };
}

function responseOf(payload: unknown): McpElicitationResponse | null {
  if (!isRecord(payload)) {
    return null;
  }
  if ('error' in payload) {
    return { action: 'cancel' };
  }
  const result = payload.result;
  if (!isRecord(result)) {
    return { action: 'cancel' };
  }
  if (result.action === 'accept') {
    const content = isRecord(result.content) ? result.content : {};
    return { action: 'accept', content };
  }
  if (result.action === 'decline') {
    return { action: 'decline' };
  }
  return { action: 'cancel' };
}

/**
 * Bridges server-initiated MCP elicitation requests over the client's GET SSE
 * stream. Stateless JSON-RPC POST clients receive null (unsupported) and tools
 * fall back to a non-interactive error.
 */
export class McpElicitationBroker {
  private readonly streams = new Map<string, (chunk: string) => void>();
  private readonly capabilities = new Map<string, ClientElicitationCapabilities>();
  private readonly pending = new Map<string, PendingElicitation>();

  constructor(private readonly timeoutMs: number = DEFAULT_ELICITATION_TIMEOUT_MS) {}

  registerStream(tokenId: string, write: (chunk: string) => void): () => void {
    this.streams.set(tokenId, write);
    return () => {
      if (this.streams.get(tokenId) === write) {
        this.streams.delete(tokenId);
      }
    };
  }

  clear(tokenId: string): void {
    this.streams.delete(tokenId);
    this.capabilities.delete(tokenId);
    for (const [id, entry] of this.pending) {
      if (entry.tokenId === tokenId) {
        this.pending.delete(id);
        entry.resolve({ action: 'cancel' });
      }
    }
  }

  noteInitialize(tokenId: string, params: unknown): void {
    this.capabilities.set(tokenId, parseElicitationCapabilities(params));
  }

  supportsForm(tokenId: string): boolean {
    if (!this.streams.has(tokenId)) {
      return false;
    }
    // Capabilities live in memory; after a server restart a reconnected client
    // keeps its existing token and SSE stream without re-running initialize.
    return this.capabilities.get(tokenId)?.form ?? true;
  }

  async elicit(
    tokenId: string,
    request: McpElicitationRequest,
    signal?: AbortSignal,
  ): Promise<McpElicitationResponse | null> {
    if (!this.supportsForm(tokenId)) {
      return null;
    }
    const write = this.streams.get(tokenId);
    if (write === undefined) {
      return null;
    }
    if (signal?.aborted === true) {
      return { action: 'cancel' };
    }
    const id = `elicit:${randomUUID()}`;
    const key = idKey(id);
    const response = new Promise<McpElicitationResponse>((resolve) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const onAbort = (): void => {
        finish({ action: 'cancel' });
      };
      const finish = (value: McpElicitationResponse): void => {
        if (settled) {
          return;
        }
        settled = true;
        if (timer !== undefined) {
          clearTimeout(timer);
        }
        signal?.removeEventListener('abort', onAbort);
        this.pending.delete(key);
        resolve(value);
      };
      this.pending.set(key, { tokenId, resolve: finish });
      timer = setTimeout(() => finish({ action: 'cancel' }), this.timeoutMs);
      timer.unref?.();
      signal?.addEventListener('abort', onAbort, { once: true });
    });
    const requestFrame = {
      jsonrpc: '2.0',
      id,
      method: 'elicitation/create',
      params: request,
    };
    try {
      write(`data: ${JSON.stringify(requestFrame)}\n\n`);
    } catch {
      const entry = this.pending.get(key);
      this.pending.delete(key);
      entry?.resolve({ action: 'cancel' });
      return null;
    }
    return await response;
  }

  handleClientMessage(tokenId: string, payload: unknown): boolean {
    if (Array.isArray(payload)) {
      let handled = false;
      for (const entry of payload) {
        if (this.handleClientMessage(tokenId, entry)) {
          handled = true;
        }
      }
      return handled;
    }
    if (!isRecord(payload) || typeof payload.method === 'string') {
      return false;
    }
    if (!Object.hasOwn(payload, 'id') || !isJsonRpcId(payload.id)) {
      return false;
    }
    const key = idKey(payload.id);
    const entry = this.pending.get(key);
    if (entry === undefined || entry.tokenId !== tokenId) {
      return false;
    }
    entry.resolve(responseOf(payload) ?? { action: 'cancel' });
    return true;
  }
}
