import { join } from 'node:path';
import { Injectable, ValidationException } from '@harnesys/brix';
import {
  type LspCompletionItem,
  type LspCompletionList,
  type LspCompletionRequest,
  type LspCompletionResolveRequest,
  type LspDiagnostic,
  type LspDiagnosticsRequest,
  type LspHover,
  type LspLocation,
  LspPort,
  type LspPositionRequest,
} from '../../domain/lsp/lsp.port.ts';
import { readOrgLspFile } from '../../domain/lsp/org-lsp-file.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { PluginRegistryPort } from '../../domain/plugin/plugin-registry.port.ts';
import { PluginRuntimePort } from '../../domain/plugin/plugin-runtime.port.ts';
import { ToolchainPort } from '../../domain/toolchain/toolchain.port.ts';
import { relativePathFromUri, toDiagnostic } from './lsp-messages.ts';
import { LspSessionPool } from './lsp-session-pool.ts';
import {
  extensionOwnerMap,
  extensionServersMap,
  type ResolvedLspServer,
  type ResolvedLspSpec,
  resolveLspServers,
} from './server-resolution.ts';
import type { LspSpawnOptions } from './spawn-lsp-server.ts';
import type { StdioLspSession } from './stdio-lsp-session.ts';

export interface OrgDiagnosticsFrame {
  orgId: string;
  cwd: string;
  serverId: string;
  path: string;
  diagnostics: LspDiagnostic[];
}

const NO_SERVER_PREFIX = 'no lsp server';

export function noLspServerError(ext: string): ValidationException {
  return new ValidationException(`${NO_SERVER_PREFIX} for ${ext}`);
}

@Injectable()
export class LspAdapter extends LspPort {
  private readonly listeners = new Set<(frame: OrgDiagnosticsFrame) => void>();
  private readonly pool: LspSessionPool;

  constructor(
    private readonly runtime: PluginRuntimePort,
    private readonly plugins: PluginRegistryPort,
    private readonly layout: HostFsLayoutPort,
    private readonly toolchain: ToolchainPort,
  ) {
    super();
    this.pool = new LspSessionPool({
      runtimeFor: (orgId) => readOrgLspFile(this.layout.lspConfigPath(orgId)).runtime,
      spawnOptions: (orgId, command) => this.spawnOptions(orgId, command),
      onMessage: (orgId, cwd, serverId, message) => this.fanOut(orgId, cwd, serverId, message),
    });
  }

  override async diagnostics(
    orgId: string,
    request: LspDiagnosticsRequest,
  ): Promise<LspDiagnostic[]> {
    const ext = pathExtension(request.path);
    const resolved = await this.resolveConfig(orgId);
    const servers = (extensionServersMap(resolved).get(ext) ?? []).filter(
      (server) => !diagnosticsDisabled(server.spec),
    );
    if (servers.length === 0) {
      throw noLspServerError(ext);
    }
    const roots = request.roots ?? [];
    const results = await Promise.all(
      servers.map(async (server) => {
        try {
          const diagnostics = await this.pool.withSession(
            orgId,
            server,
            request.cwd,
            roots,
            async (session) => {
              const found = await session.diagnostics(request.path, request.text);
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
    return this.withIntelligenceSession(orgId, request, (session) =>
      session.definition(request.path, request.line, request.character, request.text),
    );
  }

  override async references(orgId: string, request: LspPositionRequest): Promise<LspLocation[]> {
    return this.withIntelligenceSession(orgId, request, (session) =>
      session.references(request.path, request.line, request.character, request.text),
    );
  }

  override async hover(orgId: string, request: LspPositionRequest): Promise<LspHover | null> {
    return this.withIntelligenceSession(orgId, request, (session) =>
      session.hover(request.path, request.line, request.character, request.text),
    );
  }

  override async completion(
    orgId: string,
    request: LspCompletionRequest,
  ): Promise<LspCompletionList> {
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
        request.text,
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
    this.pool.invalidateOrg(orgId);
  }

  override invalidateServer(orgId: string, serverId: string): void {
    this.pool.invalidateServer(orgId, serverId);
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.dispose();
  }

  onDiagnostics(orgId: string, listener: (frame: OrgDiagnosticsFrame) => void): () => void {
    const wrapped = (frame: OrgDiagnosticsFrame): void => {
      if (frame.orgId === orgId) {
        listener(frame);
      }
    };
    this.listeners.add(wrapped);
    return () => {
      this.listeners.delete(wrapped);
    };
  }

  private async withIntelligenceSession<T>(
    orgId: string,
    request: { cwd: string; path: string; roots?: string[] },
    fn: (session: StdioLspSession) => Promise<T>,
  ): Promise<T> {
    const resolved = await this.resolveConfig(orgId);
    const ext = pathExtension(request.path);
    const owner = extensionOwnerMap(resolved).get(ext);
    if (owner === undefined) {
      throw noLspServerError(ext);
    }
    return this.pool.withSession(orgId, owner, request.cwd, request.roots ?? [], (session) =>
      fn(session),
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
    const frame: OrgDiagnosticsFrame = {
      orgId,
      cwd,
      serverId,
      path: relativePathFromUri(record.uri, cwd),
      diagnostics: diagnostics.map((diagnostic) => ({ ...diagnostic, serverId })),
    };
    for (const listener of this.listeners) {
      listener(frame);
    }
  }

  private spawnOptions(orgId: string, command: string): LspSpawnOptions {
    const override = this.toolchain.overrides(orgId)[command];
    return {
      pathEnv: this.toolchain.resolve(orgId).pathEnv,
      ...(override !== undefined && override.length > 0 ? { override } : {}),
    };
  }

  private async resolveConfig(orgId: string): Promise<ResolvedLspServer[]> {
    const file = readOrgLspFile(this.layout.lspConfigPath(orgId));
    const disabled = new Set(
      (await this.plugins.listDisabledServers(orgId)).map(
        (entry) => `plugin:${entry.pluginName}:${entry.serverId}`,
      ),
    );
    const bundle = await this.runtime.bundle(orgId);
    const approved = [];
    for (const entry of bundle.lspServers) {
      if (await this.isApproved(orgId, entry)) {
        approved.push(entry);
      }
    }
    return resolveLspServers(file.servers, approved, disabled);
  }

  private async isApproved(
    orgId: string,
    entry: { plugin: string; serverId: string },
  ): Promise<boolean> {
    const rawId = entry.serverId.split(':').slice(2).join(':');
    return (await this.plugins.approvals(orgId, entry.plugin)).includes(rawId);
  }
}

function diagnosticsDisabled(spec: ResolvedLspSpec): boolean {
  return 'diagnostics' in spec && spec.diagnostics === false;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function pathExtension(path: string): string {
  const base = join('', path).split('/').pop() ?? path;
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot) : '';
}
