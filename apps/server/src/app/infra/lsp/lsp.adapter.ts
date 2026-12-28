import { pathToFileURL } from 'node:url';
import { Injectable, ValidationException } from '@harnesys/brix';
import {
  type LspCompletionItem,
  type LspCompletionList,
  type LspCompletionRequest,
  type LspCompletionResolveRequest,
  type LspDiagnostic,
  type LspDiagnosticsRequest,
  type LspDocumentSyncRequest,
  type LspDocumentSyncResult,
  type LspHover,
  type LspLocation,
  LspPort,
  type LspPositionRequest,
} from '../../domain/lsp/lsp.port.ts';
import { readOrgLspFile } from '../../domain/lsp/org-lsp-file.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { PluginRegistryPort } from '../../domain/plugin/plugin-registry.port.ts';
import { PluginRuntimePort } from '../../domain/plugin/plugin-runtime.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { ToolchainPort } from '../../domain/toolchain/toolchain.port.ts';
import { diagnosticsDisabled, errorMessage, pathExtension } from './lsp-adapter-helpers.ts';
import { resolveLspConfig } from './lsp-config.ts';
import { LspDiagnosticsHub, type OrgDiagnosticsFrame } from './lsp-diagnostics-hub.ts';
import { LspDocumentCoordinator } from './lsp-document-coordinator.ts';
import { relativePathFromUri, toDiagnostic } from './lsp-messages.ts';
import { LspSessionPool } from './lsp-session-pool.ts';
import {
  extensionOwnerMap,
  extensionServersMap,
  type ResolvedLspServer,
} from './server-resolution.ts';
import type { LspSpawnOptions } from './spawn-lsp-server.ts';
import type { StdioLspSession } from './stdio-lsp-session.ts';

export type { OrgDiagnosticsFrame } from './lsp-diagnostics-hub.ts';

const NO_SERVER_PREFIX = 'no lsp server';

export function noLspServerError(ext: string): ValidationException {
  return new ValidationException(`${NO_SERVER_PREFIX} for ${ext}`);
}

@Injectable()
export class LspAdapter extends LspPort {
  private readonly hub = new LspDiagnosticsHub();
  private readonly coordinator: LspDocumentCoordinator;
  private readonly pool: LspSessionPool;

  constructor(
    private readonly runtime: PluginRuntimePort,
    private readonly plugins: PluginRegistryPort,
    private readonly layout: HostFsLayoutPort,
    private readonly toolchain: ToolchainPort,
    private readonly sources: SourceRegistryPort,
  ) {
    super();
    this.pool = new LspSessionPool({
      runtimeFor: (orgId) => readOrgLspFile(this.layout.lspConfigPath(orgId)).runtime,
      spawnOptions: (orgId, command) => this.spawnOptions(orgId, command),
      onMessage: (orgId, cwd, serverId, message) => this.fanOut(orgId, cwd, serverId, message),
    });
    this.coordinator = new LspDocumentCoordinator({
      pushDocument: (orgId, cwd, path, text, sourceId) =>
        this.pushDocument(orgId, cwd, path, text, sourceId),
      refreshDiagnostics: (orgId, cwd, path, text, sourceId) =>
        this.refreshDocumentDiagnostics(orgId, cwd, path, text, sourceId),
    });
  }

  override syncDocument(
    orgId: string,
    request: LspDocumentSyncRequest,
  ): Promise<LspDocumentSyncResult> {
    return this.coordinator.sync(orgId, request);
  }

  override async diagnostics(
    orgId: string,
    request: LspDiagnosticsRequest,
  ): Promise<LspDiagnostic[]> {
    const ext = pathExtension(request.path);
    const servers = await this.diagnosticServers(orgId, ext, request.sourceId);
    if (servers.length === 0) {
      throw noLspServerError(ext);
    }
    const roots = request.roots ?? [];
    const text = this.effectiveText(orgId, request.cwd, request.path, request.text);
    const results = await Promise.all(
      servers.map(async (server) => {
        try {
          const diagnostics = await this.pool.withSession(
            orgId,
            server,
            request.cwd,
            roots,
            async (session) => {
              const found = await session.diagnostics(request.path, text);
              return found.map((diagnostic) => ({ ...diagnostic, serverId: server.serverId }));
            },
          );
          return { diagnostics, error: undefined };
        } catch (error) {
          return {
            diagnostics: [] as LspDiagnostic[],
            error: `${server.serverId}: ${errorMessage(error)}`,
          };
        }
      }),
    );
    const failures = results.flatMap((result) =>
      result.error === undefined ? [] : [result.error],
    );
    if (failures.length === servers.length) {
      throw new Error(`LSP diagnostics failed for ${ext} (${failures.join('; ')})`);
    }
    return results.flatMap((result) => result.diagnostics);
  }

  override async definition(orgId: string, request: LspPositionRequest): Promise<LspLocation[]> {
    const text = this.effectiveText(orgId, request.cwd, request.path, request.text);
    return this.withIntelligenceSession(orgId, request, (session) =>
      session.definition(request.path, request.line, request.character, text),
    );
  }

  override async references(orgId: string, request: LspPositionRequest): Promise<LspLocation[]> {
    const text = this.effectiveText(orgId, request.cwd, request.path, request.text);
    return this.withIntelligenceSession(orgId, request, (session) =>
      session.references(request.path, request.line, request.character, text),
    );
  }

  override async hover(orgId: string, request: LspPositionRequest): Promise<LspHover | null> {
    const text = this.effectiveText(orgId, request.cwd, request.path, request.text);
    return this.withIntelligenceSession(orgId, request, (session) =>
      session.hover(request.path, request.line, request.character, text),
    );
  }

  override async completion(
    orgId: string,
    request: LspCompletionRequest,
  ): Promise<LspCompletionList> {
    const text = this.effectiveText(orgId, request.cwd, request.path, request.text);
    return this.withIntelligenceSession(orgId, request, (session) =>
      session.completion(
        request.path,
        request.line,
        request.character,
        {
          ...(request.triggerKind !== undefined ? { triggerKind: request.triggerKind } : {}),
          ...(request.triggerCharacter !== undefined
            ? { triggerCharacter: request.triggerCharacter }
            : {}),
        },
        text,
      ),
    );
  }

  override async resolveCompletion(
    orgId: string,
    request: LspCompletionResolveRequest,
  ): Promise<LspCompletionItem> {
    return this.withIntelligenceSession(orgId, request, (session) =>
      session.resolveCompletion(request.path, request.item),
    );
  }

  override invalidateOrg(orgId: string): void {
    this.coordinator.invalidateOrg(orgId);
    this.hub.clearOrg(orgId);
    this.pool.invalidateOrg(orgId);
  }

  override invalidateServer(orgId: string, serverId: string): void {
    this.pool.invalidateServer(orgId, serverId);
    this.hub.clearServer(orgId, serverId);
  }

  async onModuleDestroy(): Promise<void> {
    this.coordinator.dispose();
    await this.pool.dispose();
  }

  onDiagnostics(orgId: string, listener: (frame: OrgDiagnosticsFrame) => void): () => void {
    return this.hub.subscribe(orgId, listener);
  }

  private effectiveText(
    orgId: string,
    cwd: string,
    path: string,
    explicit: string | undefined,
  ): string | undefined {
    return this.coordinator.effectiveText(orgId, cwd, path, explicit);
  }

  private async withIntelligenceSession<T>(
    orgId: string,
    request: { sourceId?: string; cwd: string; path: string; roots?: string[] },
    fn: (session: StdioLspSession) => Promise<T>,
  ): Promise<T> {
    const resolved = await this.resolveConfig(orgId, request.sourceId);
    const ext = pathExtension(request.path);
    const owner = extensionOwnerMap(resolved).get(ext);
    if (owner === undefined) {
      throw noLspServerError(ext);
    }
    return this.pool.withSession(orgId, owner, request.cwd, request.roots ?? [], (session) =>
      fn(session),
    );
  }

  private async diagnosticServers(
    orgId: string,
    ext: string,
    sourceId?: string,
  ): Promise<ResolvedLspServer[]> {
    const resolved = await this.resolveConfig(orgId, sourceId);
    return (extensionServersMap(resolved).get(ext) ?? []).filter(
      (server) => !diagnosticsDisabled(server.spec),
    );
  }

  private async pushDocument(
    orgId: string,
    cwd: string,
    path: string,
    text: string,
    sourceId?: string,
  ): Promise<void> {
    const ext = pathExtension(path);
    const resolved = await this.resolveConfig(orgId, sourceId);
    const servers = extensionServersMap(resolved).get(ext) ?? [];
    if (servers.length === 0) {
      return;
    }
    await Promise.allSettled(
      servers.map((server) =>
        this.pool.withSession(orgId, server, cwd, [], (session) =>
          session.syncDocument(path, text),
        ),
      ),
    );
  }

  private async refreshDocumentDiagnostics(
    orgId: string,
    cwd: string,
    path: string,
    text: string,
    sourceId?: string,
  ): Promise<void> {
    const ext = pathExtension(path);
    let servers: ResolvedLspServer[];
    try {
      servers = await this.diagnosticServers(orgId, ext, sourceId);
    } catch {
      return;
    }
    if (servers.length === 0) {
      return;
    }
    const framePath = relativePathFromUri(pathToFileURL(path).href, cwd);
    await Promise.all(
      servers.map(async (server) => {
        try {
          const diagnostics = await this.pool.withSession(
            orgId,
            server,
            cwd,
            [],
            async (session) => {
              const found = await session.diagnostics(path, text);
              return found.map((diagnostic) => ({ ...diagnostic, serverId: server.serverId }));
            },
          );
          this.hub.publish({
            orgId,
            cwd,
            serverId: server.serverId,
            path: framePath,
            diagnostics,
          });
        } catch {}
      }),
    );
  }

  private fanOut(
    orgId: string,
    cwd: string,
    serverId: string,
    message: Record<string, unknown>,
  ): void {
    if (message.method !== 'textDocument/publishDiagnostics') {
      return;
    }
    const params = message.params;
    if (typeof params !== 'object' || params === null) {
      return;
    }
    const record = params as { uri?: unknown; diagnostics?: unknown };
    if (typeof record.uri !== 'string' || !Array.isArray(record.diagnostics)) {
      return;
    }
    const diagnostics = record.diagnostics
      .map((raw) => toDiagnostic(raw, record.uri as string, cwd))
      .filter((item) => item !== undefined);
    this.hub.publish({
      orgId,
      cwd,
      serverId,
      path: relativePathFromUri(record.uri, cwd),
      diagnostics: diagnostics.map((diagnostic) => ({ ...diagnostic, serverId })),
    });
  }

  private spawnOptions(orgId: string, command: string): LspSpawnOptions {
    const override = this.toolchain.overrides(orgId)[command];
    return {
      pathEnv: this.toolchain.resolve(orgId).pathEnv,
      ...(override !== undefined && override.length > 0 ? { override } : {}),
    };
  }

  private resolveConfig(orgId: string, sourceId?: string): Promise<ResolvedLspServer[]> {
    return resolveLspConfig(
      {
        layout: this.layout,
        plugins: this.plugins,
        runtime: this.runtime,
        sources: this.sources,
      },
      orgId,
      sourceId,
    );
  }
}
