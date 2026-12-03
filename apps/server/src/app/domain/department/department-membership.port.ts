import type { DepartmentMemberPatch, DepartmentMemberRecord } from './department.ts';

export abstract class DepartmentMembershipPort {
  abstract listByOrg(orgId: string): Promise<DepartmentMemberRecord[]>;
  abstract listByDepartment(orgId: string, departmentId: string): Promise<DepartmentMemberRecord[]>;
  abstract listByActor(orgId: string, actorId: string): Promise<DepartmentMemberRecord[]>;
  abstract find(
    orgId: string,
    departmentId: string,
    actorId: string,
  ): Promise<DepartmentMemberRecord | null>;
  abstract upsert(member: DepartmentMemberRecord): Promise<DepartmentMemberRecord>;
  abstract update(
    orgId: string,
    departmentId: string,
    actorId: string,
    patch: DepartmentMemberPatch,
  ): Promise<DepartmentMemberRecord | null>;
  abstract remove(orgId: string, departmentId: string, actorId: string): Promise<void>;
}
