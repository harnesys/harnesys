import type { AppRecord, AppUpdatePatch } from '../records.ts';

export abstract class AppRepositoryPort {
  abstract list(orgId: string): Promise<AppRecord[]>;
  abstract listByKind(orgId: string, kind: string): Promise<AppRecord[]>;
  abstract findById(orgId: string, appId: string): Promise<AppRecord | null>;
  abstract insert(record: AppRecord): Promise<void>;
  abstract update(orgId: string, appId: string, patch: AppUpdatePatch): Promise<AppRecord>;
  abstract remove(orgId: string, appId: string): Promise<void>;
}
