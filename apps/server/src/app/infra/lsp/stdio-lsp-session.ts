import { realpathSync } from 'node:fs';
import { isAbsolute, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { LspDiagnostic, LspHover, LspLocation, LspServerSpec } from 'harnesys';
import { LSP_RUN_ROOT_GUIDANCE } from 'harnesys/lsp';
import { LspDocuments } from './lsp-documents.ts';
import { isRecord, normalizeHover, normalizeLocations, toDiagnostic } from './lsp-messages.ts';
import { LspPendingRequests } from './lsp-pending-requests.ts';
import {
  enrichInitializationOptions,
  resolveWorkspaceConfiguration,
  sessionSettings,
} from './lsp-session-config.ts';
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
  private supportsPullDiagnostics = false;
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
  async diagnostics(filePath: string): Promise<LspDiagnostic[]> {
    this.requireAlive();
    const absPath = this.resolvePath(filePath);
    if (!this.supportsPullDiagnostics) {
      return this.documents.diagnostics(absPath, () => this.alive);
    }
    await this.documents.syncIfChangedOnDisk(await this.ensureOpen(absPath));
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
  definition(filePath: string, line: number, character: number): Promise<LspLocation[]> {
    return this.positional(
      this.resolvePath(filePath),
      'textDocument/definition',
      { position: { line, character } },
      (result) => normalizeLocations(result, this.projectRoot),
    );
  }
  references(filePath: string, line: number, character: number): Promise<LspLocation[]> {
    return this.positional(
      this.resolvePath(filePath),
      'textDocument/references',
      { position: { line, character }, context: { includeDeclaration: true } },
      (result) => normalizeLocations(result, this.projectRoot),
    );
  }
  hover(filePath: string, line: number, character: number): Promise<LspHover | null> {
    return this.positional(
      this.resolvePath(filePath),
      'textDocument/hover',
      { position: { line, character } },
      normalizeHover,
    );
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
  private async ensureOpen(absPath: string): Promise<string> {
    this.requireAlive();
    if (!this.initialized) {
      throw new Error('LSP session not initialized');
    }
    await this.documents.ensureOpen(absPath);
    return absPath;
  }
  private async positional<T>(
    absPath: string,
    method: 'textDocument/definition' | 'textDocument/references' | 'textDocument/hover',
    params: Record<string, unknown>,
    normalize: (result: unknown) => T,
  ): Promise<T> {
    this.requireAlive();
    await this.documents.syncIfChangedOnDisk(await this.ensureOpen(absPath));
    const result = await this.request(method, {
      textDocument: { uri: pathToFileURL(absPath).href },
      ...params,
    });
    return normalize(result);
  }
  private async initialize(): Promise<void> {
    const rootUri = pathToFileURL(this.projectRoot).href;
    const initializeResult = await this.request(
      'initialize',
      {
        processId: process.pid,
        rootUri,
        capabilities: {
          textDocument: {
            synchronization: { didSave: true },
            hover: { contentFormat: ['markdown', 'plaintext'] },
            definition: { linkSupport: true },
            references: {},
            publishDiagnostics: {},
            diagnostic: {},
          },
          workspace: { configuration: true, workspaceFolders: true },
          project: { projectFolders: true },
        },
        projectFolders: [{ uri: rootUri, name: 'project' }],
        initializationOptions: enrichInitializationOptions(this.config),
      },
      this.config.startupTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
    );
    const capabilities = isRecord(initializeResult) ? initializeResult.capabilities : undefined;
    this.supportsPullDiagnostics =
      isRecord(capabilities) && Boolean(capabilities.diagnosticProvider);
    this.notifyMessage({ jsonrpc: '2.0', method: 'initialized', params: {} });
    this.notifyMessage({
      jsonrpc: '2.0',
      method: 'workspace/didChangeConfiguration',
      params: { settings: sessionSettings(this.config, this.projectRoot) },
    });
    this.initialized = true;
  }
  private resolvePath(filePath: string): string {
    const abs = isAbsolute(filePath) ? resolve(filePath) : resolve(this.projectRoot, filePath);
    const candidates = new Set([abs]);
    try {
      candidates.add(realpathSync(abs));
    } catch {}
    for (const root of [this.projectRoot, ...this.allowedRoots]) {
      for (const candidate of candidates) {
        if (candidate === root || candidate.startsWith(`${root}${sep}`)) {
          return abs;
        }
      }
    }
    throw new Error(
      `path outside project: ${filePath} (this language server is rooted at ${this.projectRoot}; ${LSP_RUN_ROOT_GUIDANCE})`,
    );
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
      this.respondToServerRequest(message.id, message.method, message.params);
      return;
    }
    if (this.handleResponse(message)) {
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
    this.emit(message);
  }
  private handleResponse(message: Record<string, unknown>): boolean {
    if (message.method !== undefined || message.id === undefined) {
      return false;
    }
    if (typeof message.id === 'number') {
      if (message.error !== undefined && message.error !== null) {
        const detail =
          typeof message.error === 'string' ? message.error : JSON.stringify(message.error);
        this.requests.reject(message.id, new Error(`LSP error: ${detail}`));
        return true;
      }
      this.requests.resolve(message.id, message.result);
    }
    return true;
  }
  private respondToServerRequest(id: unknown, method: string, params: unknown): void {
    if (method === 'workspace/configuration') {
      const settings = sessionSettings(this.config, this.projectRoot);
      this.transport.write({
        jsonrpc: '2.0',
        id,
        result: resolveWorkspaceConfiguration(settings, params),
      });
      return;
    }
    if (method === 'workspace/workspaceFolders') {
      this.transport.write({
        jsonrpc: '2.0',
        id,
        result: [{ uri: pathToFileURL(this.projectRoot).href, name: 'project' }],
      });
      return;
    }
    if (
      method === 'window/workDoneProgress/create' ||
      method === 'client/registerCapability' ||
      method === 'client/unregisterCapability'
    ) {
      this.transport.write({ jsonrpc: '2.0', id, result: null });
      return;
    }
    this.transport.write({
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `method not supported: ${method}` },
    });
  }
  private emit(message: Record<string, unknown>): void {
    for (const listener of this.listeners) {
      try {
        listener(message);
      } catch {}
    }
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
function realpathOrSelf(target: string): string {
  try {
    return realpathSync(target);
  } catch {
    return target;
  }
}
