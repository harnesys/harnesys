import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { OrgSettings, OrgSettingsPatch, ToolchainSettings } from '@harnesys/contracts';
import { authorize } from '../../domain/identity/authorize.ts';
import { type Principal } from '../../domain/identity/principal.ts';
import { LspPort } from '../../domain/lsp/lsp.port.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { ToolchainPort } from '../../domain/toolchain/toolchain.port.ts';

export interface SetOrgSettingsRequest {
  orgId: string;
  patch: OrgSettingsPatch;
  principal?: Principal;
}

@Injectable()
export class SetOrgSettingsUseCase {
  constructor(
    private readonly orgSettings: OrgSettingsPort,
    private readonly toolchain: ToolchainPort,
    private readonly lsp: LspPort,
  ) {}

  async execute(request: SetOrgSettingsRequest): Promise<OrgSettings> {
    if (
      request.principal !== undefined &&
      !authorize(request.principal, 'org.update', { orgId: request.orgId })
    ) {
      throw new ForbiddenException('org.update capability is required');
    }
    const before = await this.orgSettings.load(request.orgId);
    const after = await this.orgSettings.set(request.orgId, request.patch);
    if (hasToolchainChanged(before.toolchain, after.toolchain)) {
      this.toolchain.invalidate(request.orgId);
      this.lsp.invalidateOrg(request.orgId);
    }
    return after;
  }
}

function hasToolchainChanged(before: ToolchainSettings, after: ToolchainSettings): boolean {
  return JSON.stringify(before) !== JSON.stringify(after);
}
