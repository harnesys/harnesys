import type { DepartmentMemberPublic, DepartmentPublic } from '@harnesys/contracts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import { toActorRef } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import {
  DepartmentCycleException,
  DepartmentDepthExceededException,
  DepartmentNotFoundException,
  DepartmentValidationException,
} from '../../domain/department/department.error.ts';
import type {
  DepartmentMemberRecord,
  DepartmentRecord,
} from '../../domain/department/department.ts';
import { DEPARTMENT_CHAIN_MAX_DEPTH } from '../../domain/department/department-chain.ts';
import { DepartmentMembershipPort } from '../../domain/department/department-membership.port.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';

export function toDepartmentPublic(
  record: DepartmentRecord,
  members: readonly DepartmentMemberRecord[],
  actors: ReadonlyMap<string, ActorRecord>,
): DepartmentPublic {
  const publicMembers: DepartmentMemberPublic[] = members
    .filter((member) => actors.has(member.actorId))
    .sort(
      (left, right) =>
        left.joinedAt.localeCompare(right.joinedAt) || left.actorId.localeCompare(right.actorId),
    )
    .map((member) => ({
      actor: toActorRef(actorOf(actors, member.actorId)),
      role: member.role,
      isPrimary: member.isPrimary,
      joinedAt: member.joinedAt,
    }));
  const leadMember = publicMembers.find((member) => member.role === 'lead') ?? null;
  return {
    id: record.id,
    orgId: record.orgId,
    name: record.name,
    kind: record.kind,
    description: record.description,
    parentId: record.parentId,
    lead: leadMember?.actor ?? null,
    members: publicMembers,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export async function loadDepartmentPublic(
  memberships: DepartmentMembershipPort,
  actors: ActorDirectoryPort,
  orgId: string,
  record: DepartmentRecord,
): Promise<DepartmentPublic> {
  const members = await memberships.listByDepartment(orgId, record.id);
  const directory = await actors.listAll(orgId);
  return toDepartmentPublic(record, members, actorMapById(directory));
}

export function membersByDepartment(
  members: readonly DepartmentMemberRecord[],
): Map<string, DepartmentMemberRecord[]> {
  const grouped = new Map<string, DepartmentMemberRecord[]>();
  for (const member of members) {
    const list = grouped.get(member.departmentId) ?? [];
    list.push(member);
    grouped.set(member.departmentId, list);
  }
  return grouped;
}

export function actorMapById(actors: readonly ActorRecord[]): Map<string, ActorRecord> {
  return new Map(actors.map((actor) => [actor.id, actor]));
}

export function assertParentAssignment(
  departments: readonly DepartmentRecord[],
  departmentId: string,
  parentId: string | null,
): void {
  if (parentId === null) {
    return;
  }
  const byId = new Map(departments.map((department) => [department.id, department]));
  const parent = byId.get(parentId);
  if (parent === undefined) {
    throw new DepartmentValidationException(
      `Unknown parent unit: ${parentId}; call org_directory to list units and retry with an existing id, or omit parentId to place the unit at the root`,
      { departmentId, parentId },
    );
  }
  const visited = new Set<string>();
  let current: DepartmentRecord | null = parent;
  let depth = 1;
  while (current !== null) {
    if (current.id === departmentId) {
      throw new DepartmentCycleException(departmentId, parentId);
    }
    if (visited.has(current.id)) {
      return;
    }
    visited.add(current.id);
    if (depth > DEPARTMENT_CHAIN_MAX_DEPTH) {
      throw new DepartmentDepthExceededException(
        departmentId,
        parentId,
        DEPARTMENT_CHAIN_MAX_DEPTH,
      );
    }
    depth += 1;
    current = current.parentId === null ? null : (byId.get(current.parentId) ?? null);
  }
}

export async function requireDepartment(
  departments: DepartmentRegistryPort,
  orgId: string,
  departmentId: string,
): Promise<DepartmentRecord> {
  const found = await departments.findById(orgId, departmentId);
  if (!found) {
    throw new DepartmentNotFoundException(departmentId);
  }
  return found;
}

export function assertNonEmptyDepartmentName(name: string | undefined): string {
  const trimmed = name?.trim();
  if (!trimmed) {
    throw new DepartmentValidationException('department name is required');
  }
  return trimmed;
}

function actorOf(actors: ReadonlyMap<string, ActorRecord>, actorId: string): ActorRecord {
  const actor = actors.get(actorId);
  if (actor === undefined) {
    throw new DepartmentValidationException(`actor ${actorId} is missing from the directory`);
  }
  return actor;
}
