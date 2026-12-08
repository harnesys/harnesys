import type {
  DirectoryActorRef,
  DirectoryActorRow,
  DirectoryOwnerHealth,
  DirectoryTeamMember,
  DirectoryTeamUnit,
  DirectoryUnitRow,
} from 'harnesys';
import type { ActorRecord, AgentOwnerLink } from '../../../domain/actor/actor.ts';
import { toActorRef } from '../../../domain/actor/actor.ts';
import type {
  DepartmentMemberRecord,
  DepartmentRecord,
} from '../../../domain/department/department.ts';
import { type PresenceSnapshot, resolveActorPresence } from '../../../domain/presence/presence.ts';

export const ACTOR_LIMIT = 100;
export const UNIT_LIMIT = 200;
const TEAMMATE_LIMIT = 12;
const CHAIN_LIMIT = 20;

export type DirectoryOwnerMap = Map<string, AgentOwnerLink>;

export interface DirectoryIndex {
  orgId: string;
  units: DepartmentRecord[];
  byId: Map<string, DepartmentRecord>;
  membersByDepartment: Map<string, DepartmentMemberRecord[]>;
  membershipsByActor: Map<string, DepartmentMemberRecord[]>;
  actors: Map<string, ActorRecord>;
  presence: PresenceSnapshot;
}

export function actorRowOf(
  index: DirectoryIndex,
  actor: ActorRecord,
  link: AgentOwnerLink | undefined,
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
    ...toDirectoryActorRef(index, actor),
    units,
    owner:
      actor.kind === 'agent' && link?.owner !== null && link?.owner !== undefined
        ? toDirectoryActorRef(index, link.owner)
        : null,
    ownerActorId: actor.kind === 'agent' ? (link?.ownerActorId ?? null) : null,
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
            return actor === undefined ? null : toDirectoryActorRef(index, actor);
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
    lead: leadActor === undefined ? null : toDirectoryActorRef(index, leadActor),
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
      actor: toDirectoryActorRef(index, actor),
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

export function toDirectoryActorRef(index: DirectoryIndex, actor: ActorRecord): DirectoryActorRef {
  return {
    ...toActorRef(actor),
    presence: resolveActorPresence(actor, index.presence),
    lastSeenAt: actor.kind === 'user' ? (actor.lastSeenAt ?? null) : null,
    agentId: actor.kind === 'agent' ? actor.refId : null,
  };
}

function ownerHealthOf(index: DirectoryIndex, owners: DirectoryOwnerMap): DirectoryOwnerHealth {
  let activePeople = 0;
  let agentsWithoutOwner = 0;
  let agentsWithUnresolvedOwner = 0;
  for (const actor of index.actors.values()) {
    if (actor.kind === 'user') {
      if (actor.status === 'active') {
        activePeople += 1;
      }
      continue;
    }
    if (actor.status !== 'active' || !actor.listed) {
      continue;
    }
    const link = owners.get(actor.refId);
    if (link === undefined || link.ownerActorId === null) {
      agentsWithoutOwner += 1;
    } else if (!isResolvedOwner(link.owner)) {
      agentsWithUnresolvedOwner += 1;
    }
  }
  return { activePeople, agentsWithoutOwner, agentsWithUnresolvedOwner };
}

function ownerWarningsOf(
  index: DirectoryIndex,
  owners: DirectoryOwnerMap,
  health: DirectoryOwnerHealth,
): string[] {
  const warnings: string[] = [];
  if (health.agentsWithoutOwner > 0) {
    const example = firstOwnerlessAgentId(index, owners);
    const subject =
      health.agentsWithoutOwner === 1
        ? '1 active agent has'
        : `${health.agentsWithoutOwner} active agents have`;
    if (health.activePeople > 1) {
      warnings.push(
        `${subject} no owner; multi-person org, so the single-person owner backfill was skipped; set one with org_agent_owner_set using agentId (e.g. ${example}).`,
      );
    } else if (health.activePeople === 1) {
      warnings.push(
        `${subject} no explicit owner; the single-person owner backfill left them unassigned because it needs exactly one active person who also holds org.delete; set one with org_agent_owner_set using agentId (e.g. ${example}).`,
      );
    }
  }
  if (health.agentsWithUnresolvedOwner > 0) {
    const example = firstUnresolvedOwnerAgentId(index, owners);
    const subject =
      health.agentsWithUnresolvedOwner === 1
        ? '1 active agent has'
        : `${health.agentsWithUnresolvedOwner} active agents have`;
    warnings.push(
      `${subject} a configured owner that is missing, inactive, departed or not a person; run org_agent_owner_set using agentId (e.g. ${example}) with an active person ownerActorId.`,
    );
  }
  return warnings;
}

export function ownerReportOf(
  index: DirectoryIndex,
  owners: DirectoryOwnerMap,
): { ownerHealth: DirectoryOwnerHealth; warnings: string[] } {
  const ownerHealth = ownerHealthOf(index, owners);
  return { ownerHealth, warnings: ownerWarningsOf(index, owners, ownerHealth) };
}

function isResolvedOwner(owner: ActorRecord | null): boolean {
  return owner !== null && owner.kind === 'user' && owner.status === 'active';
}

function firstOwnerlessAgentId(index: DirectoryIndex, owners: DirectoryOwnerMap): string {
  for (const actor of index.actors.values()) {
    if (
      actor.kind === 'agent' &&
      actor.status === 'active' &&
      actor.listed &&
      (owners.get(actor.refId)?.ownerActorId ?? null) === null
    ) {
      return actor.refId;
    }
  }
  return 'agentId';
}

function firstUnresolvedOwnerAgentId(index: DirectoryIndex, owners: DirectoryOwnerMap): string {
  for (const actor of index.actors.values()) {
    if (
      actor.kind === 'agent' &&
      actor.status === 'active' &&
      actor.listed &&
      (owners.get(actor.refId)?.ownerActorId ?? null) !== null &&
      !isResolvedOwner(owners.get(actor.refId)?.owner ?? null)
    ) {
      return actor.refId;
    }
  }
  return 'agentId';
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
