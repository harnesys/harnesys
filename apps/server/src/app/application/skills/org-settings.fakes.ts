import {
  applyOrgSettingsPatch,
  type OrgSettings,
  type OrgSettingsPatch,
  OrgSettingsSchema,
} from '@harnesys/contracts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';

export class FakeOrgSettings extends OrgSettingsPort {
  timezone = 'UTC';
  private readonly items = new Map<string, OrgSettings>();

  get(orgId: string): OrgSettings {
    const stored = this.items.get(orgId);
    if (stored) {
      return stored;
    }
    return OrgSettingsSchema.parse({ timezone: this.timezone });
  }

  load(orgId: string): Promise<OrgSettings> {
    return Promise.resolve(this.get(orgId));
  }

  set(orgId: string, patch: OrgSettingsPatch): Promise<OrgSettings> {
    const next = applyOrgSettingsPatch(this.get(orgId), patch);
    this.items.set(orgId, next);
    return Promise.resolve(next);
  }

  evict(orgId: string): void {
    this.items.delete(orgId);
  }
}
