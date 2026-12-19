import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import type {
  LspCompletionItem,
  LspCompletionList,
  LspCompletionTriggerKind,
  LspDiagnostic,
  LspHover,
  LspLocation,
  LspServerSpec,
} from 'harnesys';
import {
  mergeCompletionItems,
  normalizeCompletionItem,
  normalizeCompletionList,
} from './lsp-completion-messages.ts';
import { toWireCompletionItem } from './lsp-completion-wire.ts';
import { LspDocuments } from './lsp-documents.ts';
import { isRecord, normalizeHover, normalizeLocations, toDiagnostic } from './lsp-messages.ts';
import { LspPendingRequests } from './lsp-pending-requests.ts';
import { respondToLspServerRequest } from './lsp-server-request-handler.ts';
import {
  type LspServerCapabilities,
  NO_LSP_SERVER_CAPABILITIES,
} from './lsp-server-capabilities.ts';
import { initializeLspSession } from './lsp-session-initialize.ts';
import { emitLspMessage, handleLspResponse } from './lsp-session-messages.ts';
import { realpathOrSelf, resolveSessionPath } from './lsp-session-path.ts';
import { LspStdioTransport } from './lsp-stdio-transport.ts';
import { type LspSpawnOptions, lspServerRoot, spawnServer } from './spawn-lsp-server.ts';

const DEFAULT_REQUEST_TIMEOUT_MS = 20000;
const DEFAULT_SHUTDOWN_TIMEOUT_MS = 5000;
type MessageListener = (message: Record<string, unknown>) => void;
export class StdioLspSession {
  private readonly proc: ReturnType<typeof Bun.spawn>;
  private readonly requests = new LspPendingRequests();
  private readonly listeners = new Set<MessageListener>();
  private readonly documents: LspDocuments;
  private readonly transport: LspStdioTransport;
  private initialized = false;
  private capabilities: LspServerCapabilities = NO_LSP_SERVER_CAPABILITIES;
  private dead = false;
  private deadReason = '';
  private disposing = false;
  private disposePromise: Promise<void> | undefined;
  private constructor(
    proc: ReturnType<typeof Bun.spawn>,
    readonly config: LspServerSpec,
    readonly projectRoot: string,
    private readonly allowedRoots: string[],
  ) {
    this.proc = proc;
    this.documents = new LspDocuments(config, (message) => this.notifyMessage(message));
    this.exited = proc.exited.then((code) => {
      this.markDead('has exited');
      return code;
    });
    this.transport = new LspStdioTransport(
      proc,
      (message) => this.handleMessage(message),
      (reason) => this.markDead(`connection lost (${reason})`),
    );
  }
  readonly exited: Promise<number | null>;
  get alive(): boolean {
    return !this.dead && !this.disposing;
  }
  private requireAlive(): void {
    if (this.dead) {
      throw new Error(`LSP server "${this.config.serverId}" ${this.deadReason || 'has exited'}`);
    }
    if (this.disposing) {
      throw new Error(`LSP server "${this.config.serverId}" is shutting down`);
    }
  }
  static async start(
    config: LspServerSpec,
    projectRoot: string,
    allowedRoots: string[] = [],
    spawn: LspSpawnOptions = { pathEnv: process.env.PATH ?? '' },
    onMessage?: MessageListener,
  ): Promise<StdioLspSession> {
    const root = realpathSync(lspServerRoot(config, projectRoot));
    const proc = spawnServer(config, root, spawn);
    const session = new StdioLspSession(proc, config, root, allowedRoots.map(realpathOrSelf));
    if (onMessage !== undefined) {
      session.onMessage(onMessage);
    }
    try {
      await session.initialize();
    } catch (error) {
      try {
        proc.kill();
      } catch {}
      session.markDead('failed to initialize');
      const detail = error instanceof Error ? error.message : String(error);
      const stderr = session.transport.stderrText.trim();
      throw new Error(stderr.length > 0 ? `${detail} (${stderr.slice(0, 400)})` : detail);
    }
    return session;
  }
  supportsPath(filePath: string): boolean {
    return this.documents.supportsPath(filePath);
  }
  onMessage(listener: MessageListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  sendRaw(message: Record<string, unknown>): void {
    this.requireAlive();
    this.documents.normalizeOutgoingDidChange(message);
    this.transport.write(message);
  }
  async diagnostics(filePath: string, text?: string): Promise<LspDiagnostic[]> {
    this.requireAlive();
    const absPath = this.resolvePath(filePath);
    if (!this.capabilities.pullDiagnostics) {
      return this.documents.diagnostics(absPath, () => this.alive, text);
    }
    await this.ensureOpen(absPath, text);
    if (text !== undefined) {
      this.documents.syncText(absPath, text);
    } else {
      await this.documents.syncIfChangedOnDisk(absPath);
    }
    const uri = pathToFileURL(absPath).href;
    let result: unknown;
    try {
      result = await this.request('textDocument/diagnostic', { textDocument: { uri } });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`pull diagnostics failed for ${uri}: ${detail}`);
    }
    const items = isRecord(result) && Array.isArray(result.items) ? result.items : [];
    return items
      .map((raw) => toDiagnostic(raw, uri, this.projectRoot))
      .filter((item): item is LspDiagnostic => item !== undefined);
  }
  async syncPath(absPath: string): Promise<void> {
    try {
      this.requireAlive();
      await this.documents.syncIfOpened(this.resolvePath(absPath));
    } catch {}
  }
  closePath(absPath: string): void {
    try {
      this.requireAlive();
      this.documents.closeIfOpened(this.resolvePath(absPath));
    } catch {}
  }
  definition(
    filePath: string,
    line: number,
    character: number,
    text?: string,
  ): Promise<LspLocation[]> {
    this.requireAlive();
    if (!this.capabilities.definition) {
      return Promise.resolve([]);
    }
    return this.positional(
      this.resolvePath(filePath),
      'textDocument/definition',
      { position: { line, character } },
      (result) => normalizeLocations(result, this.projectRoot),
      text,
    );
  }
  references(
    filePath: string,
    line: number,
    character: number,
    text?: string,
  ): Promise<LspLocation[]> {
    this.requireAlive();
    if (!this.capabilities.references) {
      return Promise.resolve([]);
    }
    return this.positional(
      this.resolvePath(filePath),
      'textDocument/references',
      { position: { line, character }, context: { includeDeclaration: true } },
      (result) => normalizeLocations(result, this.projectRoot),
      text,
    );
  }
  hover(
    filePath: string,
    line: number,
    character: number,
    text?: string,
  ): Promise<LspHover | null> {
    this.requireAlive();
    if (!this.capabilities.hover) {
      return Promise.resolve(null);
    }
    return this.positional(
      this.resolvePath(filePath),
      'textDocument/hover',
      { position: { line, character } },
      normalizeHover,
      text,
    );
  }
  completion(
    filePath: string,
    line: number,
    character: number,
    context?: { triggerKind?: LspCompletionTriggerKind; triggerCharacter?: string },
    text?: string,
  ): Promise<LspCompletionList> {
    this.requireAlive();
    if (!this.capabilities.completion) {
      return Promise.resolve({ isIncomplete: false, items: [] });
    }
    const params: Record<string, unknown> = { position: { line, character } };
    if (context?.triggerKind !== undefined) {
      params.context = {
        triggerKind: context.triggerKind,
        ...(context.triggerCharacter !== undefined
          ? { triggerCharacter: context.triggerCharacter }
          : {}),
      };
    }
    return this.positional(
      this.resolvePath(filePath),
      'textDocument/completion',
      params,
      normalizeCompletionList,
      text,
    );
  }
  async resolveCompletion(filePath: string, item: LspCompletionItem): Promise<LspCompletionItem> {
    this.requireAlive();
    if (!this.capabilities.completion) {
      return item;
    }
    const absPath = this.resolvePath(filePath);
    await this.ensureOpen(absPath);
    const result = await this.request('completionItem/resolve', toWireCompletionItem(item));
    const normalized = normalizeCompletionItem(result);
    return normalized === undefined ? item : mergeCompletionItems(item, normalized);
  }
  dispose(): Promise<void> {
    this.disposePromise ??= this.shutdown();
    return this.disposePromise;
  }
  private async shutdown(): Promise<void> {
    this.disposing = true;
    this.requests.rejectAll(new Error(`LSP server "${this.config.serverId}" is shutting down`));
    const shutdownTimeoutMs = this.config.shutdownTimeoutMs ?? DEFAULT_SHUTDOWN_TIMEOUT_MS;
    try {
      await this.request('shutdown', null, shutdownTimeoutMs);
      this.notifyMessage({ jsonrpc: '2.0', method: 'exit' });
    } catch {}
    try {
      this.proc.kill();
    } catch {}
    this.markDead('has been disposed');
  }
  private async ensureOpen(absPath: string, text?: string): Promise<string> {
    this.requireAlive();
    if (!this.initialized) {
      throw new Error('LSP session not initialized');
    }
    await this.documents.ensureOpen(absPath, text);
    return absPath;
  }
  private async positional<T>(
    absPath: string,
    method:
      | 'textDocument/definition'
      | 'textDocument/references'
      | 'textDocument/hover'
      | 'textDocument/completion',
    params: Record<string, unknown>,
    normalize: (result: unknown) => T,
    text?: string,
  ): Promise<T> {
    this.requireAlive();
    await this.ensureOpen(absPath, text);
    if (text !== undefined) {
      this.documents.syncText(absPath, text);
    } else {
      await this.documents.syncIfChangedOnDisk(absPath);
    }
    const result = await this.request(method, {
      textDocument: { uri: pathToFileURL(absPath).href },
      ...params,
    });
    return normalize(result);
  }
  private async initialize(): Promise<void> {
    await initializeLspSession({
      config: this.config,
      projectRoot: this.projectRoot,
      defaultRequestTimeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
      request: (method, params, timeoutMs) => this.request(method, params, timeoutMs),
      notify: (message) => this.notifyMessage(message),
      onCapabilities: (capabilities) => {
        this.capabilities = capabilities;
      },
    });
    this.initialized = true;
  }
  private resolvePath(filePath: string): string {
    return resolveSessionPath(filePath, this.projectRoot, this.allowedRoots);
  }
  private request(method: string, params: unknown, timeoutMs?: number): Promise<unknown> {
    if (this.dead) {
      return Promise.reject(
        new Error(`LSP server "${this.config.serverId}" ${this.deadReason || 'has exited'}`),
      );
    }
    return this.requests.create(method, timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS, (id) => {
      this.transport.write({ jsonrpc: '2.0', id, method, params });
    });
  }
  private notifyMessage(message: object): void {
    this.transport.write(message);
  }
  private handleMessage(message: Record<string, unknown>): void {
    if (typeof message.method === 'string' && message.id !== undefined) {
      respondToLspServerRequest({
        transport: this.transport,
        config: this.config,
        projectRoot: this.projectRoot,
        id: message.id,
        method: message.method,
        params: message.params,
      });
      return;
    }
    if (handleLspResponse(this.requests, message)) {
      return;
    }
    if (
      message.method === 'textDocument/publishDiagnostics' &&
      isRecord(message.params) &&
      typeof message.params.uri === 'string'
    ) {
      const uri = message.params.uri;
      const list = Array.isArray(message.params.diagnostics) ? message.params.diagnostics : [];
      this.documents.publish(uri, list, (raw, docUri) =>
        toDiagnostic(raw, docUri, this.projectRoot),
      );
    }
    emitLspMessage(this.listeners, message);
  }
  private markDead(reason: string): void {
    if (this.dead) {
      return;
    }
    this.dead = true;
    this.deadReason = reason;
    this.requests.rejectAll(new Error(`LSP server "${this.config.serverId}" ${reason}`));
  }
}
