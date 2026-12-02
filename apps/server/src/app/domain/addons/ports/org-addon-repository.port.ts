import type { JsonObject } from '@harnesys/sdk';

export type OrgAddonHealth = 'stopped' | 'running' | 'failed' | 'quarantined';

export interface OrgAddonGrantEntry {
  id: string;
  scope?: JsonObject;
}

export interface OrgAddonRow {
  orgId: string;
  addonId: string;
  version: string;
  enabled: boolean;
  grantsJson: string;
  grantsDigest: string;
  configJson: string;
  health: OrgAddonHealth;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export abstract class OrgAddonRepositoryPort {
  abstract list(orgId: string): Promise<OrgAddonRow[]>;

  abstract listAll(): Promise<OrgAddonRow[]>;

  abstract find(orgId: string, addonId: string): Promise<OrgAddonRow | null>;

  abstract findForUpdate(orgId: string, addonId: string): Promise<OrgAddonRow | null>;

  abstract upsert(row: OrgAddonRow): Promise<void>;

  abstract setEnabled(orgId: string, addonId: string, enabled: boolean): Promise<void>;

  abstract updateGrants(
    orgId: string,
    addonId: string,
    grantsJson: string,
    grantsDigest: string,
  ): Promise<void>;

  abstract updateConfig(orgId: string, addonId: string, configJson: string): Promise<void>;

  abstract updateHealth(
    orgId: string,
    addonId: string,
    health: OrgAddonHealth,
    lastError?: string | null,
  ): Promise<void>;

  abstract remove(orgId: string, addonId: string): Promise<void>;
}
