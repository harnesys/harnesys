import { Injectable } from '@harnesys/brix';
import type { ToolchainLanguage, ToolchainRuntimeVersion } from '@harnesys/contracts';
import { LspPort } from '../../domain/lsp/lsp.port.ts';
import { ToolchainPort } from '../../domain/toolchain/toolchain.port.ts';

export interface InstallRuntimeVersionRequest {
  orgId: string;
  language: ToolchainLanguage;
  version: string;
}

@Injectable()
export class InstallRuntimeVersionUseCase {
  constructor(
    private readonly toolchain: ToolchainPort,
    private readonly lsp: LspPort,
  ) {}

  async execute(request: InstallRuntimeVersionRequest): Promise<ToolchainRuntimeVersion> {
    const runtime = await this.toolchain.installRuntime(
      request.orgId,
      request.language,
      request.version.trim(),
    );
    this.lsp.invalidateOrg(request.orgId);
    return runtime;
  }
}
