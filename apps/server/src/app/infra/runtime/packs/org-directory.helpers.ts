import type {
  DirectoryActorRef,
  DirectoryActorRow,
  DirectoryTeamMember,
  DirectoryTeamUnit,
  DirectoryUnitRow,
} from 'harnesys';
import type { ActorRecord } from '../../../domain/actor/actor.ts';
import { toActorRef } from '../../../domain/actor/actor.ts';
import type {
  DepartmentMemberRecord,
  DepartmentRecord,
} from '../../../domain/department/department.ts';

export const ACTOR_LIMIT = 100;
export const UNIT_LIMIT = 200;
const TEAMMATE_LIMIT = 12;
const CHAIN_LIMIT = 20;

export interface DirectoryIndex {
  orgId: string;
  units: DepartmentRecord[];
  byId: Map<string, DepartmentRecord>;
  membersByDepartment: Map<string, DepartmentMemberRecord[]>;
  membershipsByActor: Map<string, DepartmentMemberRecord[]>;
  actors: Map<string, ActorRecord>;
}

export function actorRowOf(
  index: DirectoryIndex,
  actor: ActorRecord,
  owner: ActorRecord | null,
  openAssignments: number | null,
): DirectoryActorRow {
  const units = (index.membershipsByActor.get(actor.id) ?? []).flatMap((member) => {
    const unit = index.byId.get(member.departmentId);
    return unit === undefined
      ? []
      : [
          {
            id: unit.id,
            name: unit.name,
            role: member.role,
            isPrimary: member.isPrimary,
          },
        ];
  });
  units.sort(
    (left, right) =>
      Number(right.isPrimary) - Number(left.isPrimary) || left.name.localeCompare(right.name),
  );
  return {
    ...toDirectoryActorRef(actor),
    units,
    owner: actor.kind === 'agent' && owner !== null ? toDirectoryActorRef(owner) : null,
    openAssignments,
  };
}

export function unitRowsOf(
  index: DirectoryIndex,
  subtree: ReadonlySet<string> | null,
): DirectoryUnitRow[] {
  return index.units
    .filter((unit) => subtree === null || subtree.has(unit.id))
    .sort((left, right) => left.name.localeCompare(right.name))
    .map((unit) => unitRowOf(index, unit));
}

export function unitRowOf(index: DirectoryIndex, unit: DepartmentRecord): DirectoryUnitRow {
  const members = index.membersByDepartment.get(unit.id) ?? [];
  const lead = members.find((member) => member.role === 'lead');
  return {
    id: unit.id,
    name: unit.name,
    kind: unit.kind,
    parentId: unit.parentId,
    lead:
      lead === undefined
        ? null
        : (() => {
            const actor = index.actors.get(lead.actorId);
            return actor === undefined ? null : toDirectoryActorRef(actor);
          })(),
    memberCount: members.length,
  };
}

export function teamUnitOf(index: DirectoryIndex, unit: DepartmentRecord): DirectoryTeamUnit {
  const members = index.membersByDepartment.get(unit.id) ?? [];
  const lead = members.find((member) => member.role === 'lead');
  const leadActor = lead === undefined ? undefined : index.actors.get(lead.actorId);
  return {
    id: unit.id,
    name: unit.name,
    lead: leadActor === undefined ? null : toDirectoryActorRef(leadActor),
  };
}

export function parentTeamUnitOf(
  index: DirectoryIndex,
  parentId: string,
): DirectoryTeamUnit | null {
  const parent = index.byId.get(parentId);
  return parent === undefined ? null : teamUnitOf(index, parent);
}

export function teammatesOf(
  index: DirectoryIndex,
  unit: DepartmentRecord,
  selfActorId: string,
): DirectoryTeamMember[] {
  return (index.membersByDepartment.get(unit.id) ?? [])
    .flatMap((member) => {
      const actor = index.actors.get(member.actorId);
      return actor === undefined ||
        actor.id === selfActorId ||
        actor.status === 'departed' ||
        !actor.listed
        ? []
        : [{ actor, member }];
    })
    .sort(
      (left, right) =>
        left.member.joinedAt.localeCompare(right.member.joinedAt) ||
        left.actor.displayName.localeCompare(right.actor.displayName),
    )
    .slice(0, TEAMMATE_LIMIT)
    .map(({ actor, member }) => ({
      actor: toDirectoryActorRef(actor),
      role: member.role,
    }));
}

export function parentChainOf(index: DirectoryIndex, unit: DepartmentRecord): DirectoryUnitRow[] {
  const chain: DirectoryUnitRow[] = [];
  const visited = new Set<string>([unit.id]);
  let current = unit.parentId === null ? null : (index.byId.get(unit.parentId) ?? null);
  while (current !== null && chain.length < CHAIN_LIMIT) {
    if (visited.has(current.id)) {
      break;
    }
    visited.add(current.id);
    chain.push(unitRowOf(index, current));
    current = current.parentId === null ? null : (index.byId.get(current.parentId) ?? null);
  }
  return chain;
}

export function requireUnit(index: DirectoryIndex, departmentId: string): DepartmentRecord {
  const unit = index.byId.get(departmentId);
  if (unit === undefined) {
    throw new Error(
      `Unit "${departmentId}" was not found in this organization. Call org_directory to list units, then retry with a valid departmentId.`,
    );
  }
  return unit;
}

export function subtreeIds(index: DirectoryIndex, root: DepartmentRecord): Set<string> {
  const ids = new Set<string>([root.id]);
  const queue = [root.id];
  for (let current = queue.shift(); current !== undefined; current = queue.shift()) {
    for (const unit of index.units) {
      if (unit.parentId === current && !ids.has(unit.id)) {
        ids.add(unit.id);
        queue.push(unit.id);
      }
    }
  }
  return ids;
}

export function inSubtree(
  index: DirectoryIndex,
  actorId: string,
  subtree: ReadonlySet<string> | null,
): boolean {
  if (subtree === null) {
    return true;
  }
  return (index.membershipsByActor.get(actorId) ?? []).some((member) =>
    subtree.has(member.departmentId),
  );
}

export function matchesQuery(
  index: DirectoryIndex,
  actor: ActorRecord,
  query: string | undefined,
): boolean {
  const term = query?.trim().toLowerCase();
  if (term === undefined || term === '') {
    return true;
  }
  if (
    actor.displayName.toLowerCase().includes(term) ||
    (actor.handle?.toLowerCase().includes(term) ?? false)
  ) {
    return true;
  }
  return (index.membershipsByActor.get(actor.id) ?? []).some(
    (member) => index.byId.get(member.departmentId)?.name.toLowerCase().includes(term) ?? false,
  );
}

export function leadWarning(unit: DepartmentRecord, lead: ActorRecord | null): string | null {
  if (lead === null) {
    return `Unit ${unit.name} has no lead; ask an org owner to set one.`;
  }
  if (lead.status === 'departed') {
    return `Unit lead ${lead.displayName} has departed; ask an org owner or the parent unit lead to set a new lead.`;
  }
  if (lead.status === 'inactive') {
    return `Unit lead ${lead.displayName} is inactive; ask an org owner to set a new lead or restore the agent.`;
  }
  return null;
}

export function toDirectoryActorRef(actor: ActorRecord): DirectoryActorRef {
  return toActorRef(actor);
}

export function groupBy<T>(rows: readonly T[], keyOf: (row: T) => string): Map<string, T[]> {
  const grouped = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const list = grouped.get(key) ?? [];
    list.push(row);
    grouped.set(key, list);
  }
  return grouped;
}
