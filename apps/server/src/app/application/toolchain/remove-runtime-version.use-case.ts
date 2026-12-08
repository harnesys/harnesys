import { Injectable } from '@harnesys/brix';
import type { ToolchainLanguage } from '@harnesys/contracts';
import { TOOLCHAIN_RUNTIME_SETTING_KEY } from '@harnesys/contracts';
import { LspPort } from '../../domain/lsp/lsp.port.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { ToolchainRuntimeInUseException } from '../../domain/toolchain/toolchain.error.ts';
import { ToolchainPort } from '../../domain/toolchain/toolchain.port.ts';

export interface RemoveRuntimeVersionRequest {
  orgId: string;
  language: ToolchainLanguage;
  runtimeId: string;
}

@Injectable()
export class RemoveRuntimeVersionUseCase {
  constructor(
    private readonly toolchain: ToolchainPort,
    private readonly orgSettings: OrgSettingsPort,
    private readonly lsp: LspPort,
  ) {}

  async execute(request: RemoveRuntimeVersionRequest): Promise<void> {
    const settings = (await this.orgSettings.load(request.orgId)).toolchain;
    if (settings[TOOLCHAIN_RUNTIME_SETTING_KEY[request.language]] === request.runtimeId) {
      throw new ToolchainRuntimeInUseException(request.language, request.runtimeId);
    }
    await this.toolchain.removeRuntime(request.orgId, request.language, request.runtimeId);
    this.lsp.invalidateOrg(request.orgId);
  }
}
