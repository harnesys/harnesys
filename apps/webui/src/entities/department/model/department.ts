import type {
  ActorRef,
  DepartmentKind,
  DepartmentMemberPublic,
  DepartmentMemberRole,
  DepartmentPublic,
} from '@harnesys/contracts';

export interface Department {
  id: string;
  orgId: string;
  name: string;
  kind: DepartmentKind;
  description: string;
  parentId: string | null;
  lead: ActorRef | null;
  members: DepartmentMemberPublic[];
  createdAt: string;
  updatedAt: string;
}

export const DEPARTMENT_KIND_OPTIONS: readonly DepartmentKind[] = [
  'division',
  'department',
  'team',
  'squad',
];

const DEPARTMENT_KIND_LABELS: Record<DepartmentKind, string> = {
  division: 'Division',
  department: 'Department',
  team: 'Team',
  squad: 'Squad',
};

const DEPARTMENT_MEMBER_ROLE_LABELS: Record<DepartmentMemberRole, string> = {
  lead: 'Lead',
  deputy: 'Deputy',
  member: 'Member',
};

export function departmentKindLabel(kind: DepartmentKind): string {
  return DEPARTMENT_KIND_LABELS[kind];
}

export function departmentMemberRoleLabel(role: DepartmentMemberRole): string {
  return DEPARTMENT_MEMBER_ROLE_LABELS[role];
}

export function departmentMemberCount(department: Department): number {
  return department.members.length;
}

export function toClientDepartment(record: DepartmentPublic): Department {
  return {
    id: record.id,
    orgId: record.orgId,
    name: record.name,
    kind: record.kind,
    description: record.description,
    parentId: record.parentId,
    lead: record.lead,
    members: record.members,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}
