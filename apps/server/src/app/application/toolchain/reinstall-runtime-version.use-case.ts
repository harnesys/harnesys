import { Injectable } from '@harnesys/brix';
import type { ToolchainLanguage, ToolchainRuntimeVersion } from '@harnesys/contracts';
import { LspPort } from '../../domain/lsp/lsp.port.ts';
import { ToolchainPort } from '../../domain/toolchain/toolchain.port.ts';

export interface ReinstallRuntimeVersionRequest {
  orgId: string;
  language: ToolchainLanguage;
  runtimeId: string;
}

@Injectable()
export class ReinstallRuntimeVersionUseCase {
  constructor(
    private readonly toolchain: ToolchainPort,
    private readonly lsp: LspPort,
  ) {}

  async execute(request: ReinstallRuntimeVersionRequest): Promise<ToolchainRuntimeVersion> {
    const runtime = await this.toolchain.reinstallRuntime(
      request.orgId,
      request.language,
      request.runtimeId,
    );
    this.lsp.invalidateOrg(request.orgId);
    return runtime;
  }
}
