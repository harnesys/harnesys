import type { DepartmentKind, DepartmentMemberRole } from '@harnesys/contracts';

export interface DepartmentRecord {
  id: string;
  orgId: string;
  name: string;
  kind: DepartmentKind;
  description: string;
  parentId: string | null;
  createdAt: string;
  updatedAt: string;
}

export type DepartmentPatch = Partial<{
  name: string;
  kind: DepartmentKind;
  description: string;
  parentId: string | null;
}>;

export interface DepartmentMemberRecord {
  orgId: string;
  departmentId: string;
  actorId: string;
  role: DepartmentMemberRole;
  isPrimary: boolean;
  joinedAt: string;
}

export type DepartmentMemberPatch = Partial<{
  role: DepartmentMemberRole;
  isPrimary: boolean;
}>;
