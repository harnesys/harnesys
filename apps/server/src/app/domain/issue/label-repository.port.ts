import type { IssueLabelInsert, IssueLabelPatch, IssueLabelRecord } from './label.ts';

export abstract class IssueLabelRepositoryPort {
  abstract listByOrg(orgId: string): Promise<IssueLabelRecord[]>;
  abstract findById(orgId: string, id: string): Promise<IssueLabelRecord | undefined>;
  abstract insert(rec: IssueLabelInsert): Promise<IssueLabelRecord>;
  abstract update(orgId: string, id: string, patch: IssueLabelPatch): Promise<IssueLabelRecord>;
  abstract delete(orgId: string, id: string): Promise<void>;
}
