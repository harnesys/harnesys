import { Injectable, ValidationException } from '@harnesys/brix';
import type { OrgLspListResponse } from '@harnesys/contracts';
import { LspPort } from '../../domain/lsp/lsp.port.ts';
import { readOrgLspFile, writeOrgLspFile } from '../../domain/lsp/org-lsp-file.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { PluginRegistryPort } from '../../domain/plugin/plugin-registry.port.ts';
import { PluginRuntimePort } from '../../domain/plugin/plugin-runtime.port.ts';
import { ToolchainPort } from '../../domain/toolchain/toolchain.port.ts';
import { buildLspView } from './lsp-view.ts';

export interface PutOrgLspRequest {
  orgId: string;
  body: unknown;
}

@Injectable()
export class PutOrgLspUseCase {
  constructor(
    private readonly layout: HostFsLayoutPort,
    private readonly runtime: PluginRuntimePort,
    private readonly plugins: PluginRegistryPort,
    private readonly lsp: LspPort,
    private readonly toolchain: ToolchainPort,
  ) {}

  async execute(request: PutOrgLspRequest): Promise<OrgLspListResponse> {
    this.layout.ensureOrgDir(request.orgId);
    const path = this.layout.lspConfigPath(request.orgId);
    try {
      writeOrgLspFile(path, request.body);
    } catch (error) {
      throw new ValidationException(
        error instanceof Error ? error.message : 'invalid org LSP config',
      );
    }
    this.lsp.invalidateOrg(request.orgId);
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
