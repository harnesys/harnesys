import { Injectable, ValidationException } from '@harnesys/brix';
import type { OrgLspListResponse, PutOrgLspRuntimeBody } from '@harnesys/contracts';
import {
  readOrgLspFile,
  withRuntimeSettings,
  writeOrgLspFile,
} from '../../domain/lsp/org-lsp-file.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { PluginRegistryPort } from '../../domain/plugin/plugin-registry.port.ts';
import { PluginRuntimePort } from '../../domain/plugin/plugin-runtime.port.ts';
import { ToolchainPort } from '../../domain/toolchain/toolchain.port.ts';
import { buildLspView } from './lsp-view.ts';

export interface PutOrgLspRuntimeRequest {
  orgId: string;
  body: PutOrgLspRuntimeBody;
}

@Injectable()
export class PutOrgLspRuntimeUseCase {
  constructor(
    private readonly layout: HostFsLayoutPort,
    private readonly runtime: PluginRuntimePort,
    private readonly plugins: PluginRegistryPort,
    private readonly toolchain: ToolchainPort,
  ) {}

  async execute(request: PutOrgLspRuntimeRequest): Promise<OrgLspListResponse> {
    this.layout.ensureOrgDir(request.orgId);
    const path = this.layout.lspConfigPath(request.orgId);
    const file = readOrgLspFile(path);
    try {
      writeOrgLspFile(path, withRuntimeSettings(file.raw, request.body));
    } catch (error) {
      throw new ValidationException(
        error instanceof Error ? error.message : 'invalid org LSP config',
      );
    }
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
