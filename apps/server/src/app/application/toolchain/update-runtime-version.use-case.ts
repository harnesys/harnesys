import { Injectable } from '@harnesys/brix';
import type { ToolchainLanguage } from '@harnesys/contracts';
import { LspPort } from '../../domain/lsp/lsp.port.ts';
import {
  ToolchainPort,
  type ToolchainRuntimeUpdate,
} from '../../domain/toolchain/toolchain.port.ts';

export interface UpdateRuntimeVersionRequest {
  orgId: string;
  language: ToolchainLanguage;
  runtimeId: string;
}

@Injectable()
export class UpdateRuntimeVersionUseCase {
  constructor(
    private readonly toolchain: ToolchainPort,
    private readonly lsp: LspPort,
  ) {}

  async execute(request: UpdateRuntimeVersionRequest): Promise<ToolchainRuntimeUpdate> {
    const result = await this.toolchain.updateRuntime(
      request.orgId,
      request.language,
      request.runtimeId,
    );
    this.lsp.invalidateOrg(request.orgId);
    return result;
  }
}
