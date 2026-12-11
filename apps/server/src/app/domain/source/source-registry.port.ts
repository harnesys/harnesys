import type {
  SourceAvailability,
  SourceDistribution,
  SourceVcs,
  UiVisibility,
} from '@harnesys/contracts';

export interface SourceRecord {
  id: string;
  orgId: string;
  name: string;
  description: string | null;
  distribution: SourceDistribution;
  uiVisibility: UiVisibility;
  isDefault: boolean;
  vcs: SourceVcs | null;
  availability: SourceAvailability;
  lspJson: string | null;
  fingerprintJson: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InsertSourceInput {
  id: string;
  orgId: string;
  name: string;
  description?: string | null;
  distribution: SourceDistribution;
  uiVisibility: UiVisibility;
  isDefault: boolean;
  vcs?: SourceVcs | null;
  availability?: SourceAvailability;
  fingerprintJson?: string | null;
  createdAt: string;
  updatedAt: string;
}

export abstract class SourceRegistryPort {
  abstract list(orgId: string): Promise<SourceRecord[]>;
  abstract findById(orgId: string, sourceId: string): Promise<SourceRecord | null>;
  abstract findBySourceId(sourceId: string): Promise<SourceRecord | null>;
  abstract findDefaultSource(orgId: string): Promise<SourceRecord | null>;
  abstract insert(input: InsertSourceInput): Promise<void>;
  abstract updateVisibility(
    orgId: string,
    sourceId: string,
    uiVisibility: UiVisibility,
  ): Promise<void>;
  abstract updateName(orgId: string, sourceId: string, name: string): Promise<void>;
  abstract setDefaultSource(orgId: string, sourceId: string): Promise<void>;
  abstract updateDistribution(
    orgId: string,
    sourceId: string,
    distribution: SourceDistribution,
  ): Promise<void>;
  abstract updateVcs(orgId: string, sourceId: string, vcs: SourceVcs | null): Promise<void>;
  abstract updateAvailability(
    orgId: string,
    sourceId: string,
    availability: SourceAvailability,
  ): Promise<void>;
  abstract updateLspJson(orgId: string, sourceId: string, lspJson: string | null): Promise<void>;
  abstract updateFingerprint(
    orgId: string,
    sourceId: string,
    fingerprintJson: string | null,
  ): Promise<void>;
  abstract remove(orgId: string, sourceId: string): Promise<void>;
}
