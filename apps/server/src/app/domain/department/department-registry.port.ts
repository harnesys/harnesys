import type { DepartmentPatch, DepartmentRecord } from './department.ts';

export abstract class DepartmentRegistryPort {
  abstract list(orgId: string): Promise<DepartmentRecord[]>;
  abstract findById(orgId: string, id: string): Promise<DepartmentRecord | undefined>;
  abstract findByName(orgId: string, name: string): Promise<DepartmentRecord | undefined>;
  abstract insert(rec: DepartmentRecord): Promise<DepartmentRecord>;
  abstract update(orgId: string, id: string, patch: DepartmentPatch): Promise<DepartmentRecord>;
  abstract delete(orgId: string, id: string): Promise<void>;
}
