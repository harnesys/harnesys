import { Injectable, ValidationException } from '@harnesys/brix';
import type { OrgLspListResponse, UpsertOrgLspServerBody } from '@harnesys/contracts';
import { LspPort } from '../../domain/lsp/lsp.port.ts';
import { catalogSpecById } from '../../domain/lsp/lsp-catalog.ts';
import {
  disabledFileEntries,
  parseExtensionMap,
  readOrgLspFile,
  withServerUpsert,
  writeOrgLspFile,
} from '../../domain/lsp/org-lsp-file.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { PluginRegistryPort } from '../../domain/plugin/plugin-registry.port.ts';
import { PluginRuntimePort } from '../../domain/plugin/plugin-runtime.port.ts';
import { ToolchainPort } from '../../domain/toolchain/toolchain.port.ts';
import { buildLspView } from './lsp-view.ts';

export interface UpsertOrgLspServerRequest {
  orgId: string;
  serverId: string;
  body: UpsertOrgLspServerBody;
}

@Injectable()
export class UpsertOrgLspServerUseCase {
  constructor(
    private readonly layout: HostFsLayoutPort,
    private readonly runtime: PluginRuntimePort,
    private readonly plugins: PluginRegistryPort,
    private readonly lsp: LspPort,
    private readonly toolchain: ToolchainPort,
  ) {}

  async execute(request: UpsertOrgLspServerRequest): Promise<OrgLspListResponse> {
    if (request.serverId.startsWith('plugin:')) {
      throw new ValidationException(`lsp server ${request.serverId} belongs to a plugin`);
    }
    this.layout.ensureOrgDir(request.orgId);
    const path = this.layout.lspConfigPath(request.orgId);
    const file = readOrgLspFile(path);
    const existingRole =
      file.servers.find((server) => server.serverId === request.serverId)?.role ??
      disabledFileEntries(file.raw).find((server) => server.serverId === request.serverId)?.role;
    const role =
      request.body.role ??
      existingRole ??
      catalogSpecById(request.serverId)?.role ??
      'intelligence';
    const extensionToLanguage =
      request.body.extensionToLanguage !== undefined
        ? parseExtensionMap(request.body.extensionToLanguage)
        : undefined;
    const spec = {
      command: request.body.command.trim(),
      ...(request.body.args !== undefined ? { args: request.body.args } : {}),
      role,
      ...(extensionToLanguage !== undefined ? { extensionToLanguage } : {}),
    };
    try {
      writeOrgLspFile(path, withServerUpsert(file.raw, request.serverId, spec));
    } catch (error) {
      throw new ValidationException(
        error instanceof Error ? error.message : 'invalid org LSP config',
      );
    }
    this.lsp.invalidateServer(request.orgId, request.serverId);
    return buildLspView({
      orgId: request.orgId,
      file: readOrgLspFile(path),
      runtime: this.runtime,
      plugins: this.plugins,
      includeRaw: true,
      hasBinary: (command) => this.toolchain.hasBinary(request.orgId, command),
    });
  }
}
