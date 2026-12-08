import type { OrgSettings } from '@harnesys/contracts';

export abstract class OrgSettingsPort {
  abstract get(orgId: string): OrgSettings;
  abstract load(orgId: string): Promise<OrgSettings>;
  abstract set(orgId: string, patch: Partial<OrgSettings>): Promise<OrgSettings>;
  abstract evict(orgId: string): void;
}
