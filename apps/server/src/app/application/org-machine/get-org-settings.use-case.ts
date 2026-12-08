import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { OrgSettings } from '@harnesys/contracts';
import { authorize } from '../../domain/identity/authorize.ts';
import { type Principal } from '../../domain/identity/principal.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';

export interface GetOrgSettingsRequest {
  orgId: string;
  principal?: Principal;
}

@Injectable()
export class GetOrgSettingsUseCase {
  constructor(private readonly orgSettings: OrgSettingsPort) {}

  execute(request: GetOrgSettingsRequest): Promise<OrgSettings> {
    if (
      request.principal !== undefined &&
      !authorize(request.principal, 'org.read', { orgId: request.orgId })
    ) {
      throw new ForbiddenException('org.read capability is required');
    }
    return this.orgSettings.load(request.orgId);
  }
}
