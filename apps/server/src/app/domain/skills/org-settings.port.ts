import type { OrgSettings, OrgSettingsPatch } from '@harnesys/contracts';

export abstract class OrgSettingsPort {
  abstract get(orgId: string): OrgSettings;
  abstract load(orgId: string): Promise<OrgSettings>;
  abstract set(orgId: string, patch: OrgSettingsPatch): Promise<OrgSettings>;
  abstract evict(orgId: string): void;
  /** Optional monotonic cache version incremented whenever org settings are populated, updated, or evicted. */
  version?(orgId: string): number;
}
