import { EntityNotFoundException, Injectable } from '@harnesys/brix';
import type { OrgLspListResponse } from '@harnesys/contracts';
import { LspPort } from '../../domain/lsp/lsp.port.ts';
import {
  readOrgLspFile,
  withFileDisabled,
  writeOrgLspFile,
} from '../../domain/lsp/org-lsp-file.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { PluginRegistryPort } from '../../domain/plugin/plugin-registry.port.ts';
import { PluginRuntimePort } from '../../domain/plugin/plugin-runtime.port.ts';
import { ToolchainPort } from '../../domain/toolchain/toolchain.port.ts';
import { buildLspView, rawServerId } from './lsp-view.ts';

export interface SetOrgLspServerStateRequest {
  orgId: string;
  serverId: string;
  disabled: boolean;
}

@Injectable()
export class SetOrgLspServerStateUseCase {
  constructor(
    private readonly layout: HostFsLayoutPort,
    private readonly runtime: PluginRuntimePort,
    private readonly plugins: PluginRegistryPort,
    private readonly lsp: LspPort,
    private readonly toolchain: ToolchainPort,
  ) {}

  async execute(request: SetOrgLspServerStateRequest): Promise<OrgLspListResponse> {
    this.layout.ensureOrgDir(request.orgId);
    const path = this.layout.lspConfigPath(request.orgId);
    const file = readOrgLspFile(path);
    const hasBinary = (command: string): boolean =>
      this.toolchain.hasBinary(request.orgId, command);
    const view = await buildLspView({
      orgId: request.orgId,
      file,
      runtime: this.runtime,
      plugins: this.plugins,
      includeRaw: true,
      hasBinary,
    });
    const entry = view.servers.find((server) => server.serverId === request.serverId);
    if (entry === undefined) {
      throw new EntityNotFoundException('lsp server not found', { serverId: request.serverId });
    }
    if (!entry.origin.startsWith('plugin:')) {
      writeOrgLspFile(
        path,
        withFileDisabled(
          view.raw,
          request.serverId,
          {
            command: entry.command,
            ...(entry.args !== undefined ? { args: entry.args } : {}),
            role: entry.role,
            extensionToLanguage: entry.extensionToLanguage,
          },
          request.disabled,
        ),
      );
      this.lsp.invalidateServer(request.orgId, request.serverId);
      return buildLspView({
        orgId: request.orgId,
        file: readOrgLspFile(path),
        runtime: this.runtime,
        plugins: this.plugins,
        includeRaw: true,
        hasBinary,
      });
    }
    const bundle = await this.runtime.bundle(request.orgId);
    const pluginEntry = bundle.lspServers.find(
      (candidate) => candidate.serverId === request.serverId,
    );
    if (pluginEntry === undefined) {
      throw new EntityNotFoundException('lsp server not found', { serverId: request.serverId });
    }
    await this.plugins.setServerDisabled(
      pluginEntry.plugin,
      rawServerId(pluginEntry.serverId),
      request.orgId,
      request.disabled,
    );
    this.runtime.invalidate(request.orgId);
    this.lsp.invalidateServer(request.orgId, request.serverId);
    return buildLspView({
      orgId: request.orgId,
      file: readOrgLspFile(path),
      runtime: this.runtime,
      plugins: this.plugins,
      includeRaw: true,
      hasBinary,
    });
  }
}
