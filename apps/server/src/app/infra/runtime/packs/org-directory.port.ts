import { Injectable } from '@harnesys/brix';
import type {
  CapabilityScope,
  DirectoryListing,
  DirectoryListQuery,
  DirectoryPort,
  DirectoryTeamCard,
  DirectoryUnitDetail,
  DirectoryUnitMember,
} from 'harnesys';
import type { ActorRecord } from '../../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import { DepartmentMembershipPort } from '../../../domain/department/department-membership.port.ts';
import { DepartmentRegistryPort } from '../../../domain/department/department-registry.port.ts';
import { IssueAssignmentPort } from '../../../domain/issue/issue-assignment.port.ts';
import {
  ACTOR_LIMIT,
  actorRowOf,
  type DirectoryIndex,
  groupBy,
  inSubtree,
  leadWarning,
  matchesQuery,
  parentChainOf,
  parentTeamUnitOf,
  requireUnit,
  subtreeIds,
  teammatesOf,
  teamUnitOf,
  toDirectoryActorRef,
  UNIT_LIMIT,
  unitRowsOf,
} from './org-directory.helpers.ts';

@Injectable()
export class OrgDirectoryPort implements DirectoryPort {
  constructor(
    private readonly actors: ActorDirectoryPort,
    private readonly departments: DepartmentRegistryPort,
    private readonly memberships: DepartmentMembershipPort,
    private readonly assignments?: IssueAssignmentPort,
  ) {}

  async list(scope: CapabilityScope, query: DirectoryListQuery): Promise<DirectoryListing> {
    const index = await this.loadIndex(scope.orgId);
    const subtree =
      query.departmentId === undefined
        ? null
        : subtreeIds(index, requireUnit(index, query.departmentId));
    const owners = await this.ownersOf(index);
    const rows = [...index.actors.values()]
      .filter((actor) => actor.status !== 'departed')
      .filter((actor) => query.includeDelegates === true || actor.listed)
      .filter((actor) => query.kind === undefined || actor.kind === query.kind)
      .filter((actor) => matchesQuery(index, actor, query.query))
      .filter((actor) => inSubtree(index, actor.id, subtree))
      .sort((left, right) => left.displayName.localeCompare(right.displayName));
    const units = unitRowsOf(index, subtree);
    const page = rows.slice(0, ACTOR_LIMIT);
    const assignmentCounts =
      this.assignments === undefined
        ? null
        : await this.assignments.countOpenAssignments(
            scope.orgId,
            page.map((actor) => actor.id),
          );
    const countByActor =
      assignmentCounts === null
        ? null
        : new Map(assignmentCounts.map((row) => [row.actorId, row.count] as const));
    return {
      actors: page.map((actor) =>
        actorRowOf(
          index,
          actor,
          owners.get(actor.refId) ?? null,
          countByActor === null ? null : (countByActor.get(actor.id) ?? 0),
        ),
      ),
      units: units.slice(0, UNIT_LIMIT),
      truncated: rows.length > ACTOR_LIMIT || units.length > UNIT_LIMIT,
    };
  }

  async getUnit(scope: CapabilityScope, departmentId: string): Promise<DirectoryUnitDetail> {
    const index = await this.loadIndex(scope.orgId);
    const unit = requireUnit(index, departmentId);
    const memberRows = index.membersByDepartment.get(unit.id) ?? [];
    const leadRow = memberRows.find((member) => member.role === 'lead');
    const leadActor = leadRow === undefined ? null : (index.actors.get(leadRow.actorId) ?? null);
    const members = memberRows
      .flatMap((member) => {
        const actor = index.actors.get(member.actorId);
        return actor === undefined || actor.status === 'departed' || !actor.listed
          ? []
          : [{ actor, member }];
      })
      .sort(
        (left, right) =>
          left.member.joinedAt.localeCompare(right.member.joinedAt) ||
          left.actor.displayName.localeCompare(right.actor.displayName),
      )
      .map(
        ({ actor, member }): DirectoryUnitMember => ({
          actor: toDirectoryActorRef(actor),
          role: member.role,
          isPrimary: member.isPrimary,
        }),
      );
    const warning = leadWarning(unit, leadActor);
    return {
      unit: {
        id: unit.id,
        name: unit.name,
        kind: unit.kind,
        description: unit.description,
        parentId: unit.parentId,
      },
      lead: leadActor === null ? null : toDirectoryActorRef(leadActor),
      members,
      parentChain: parentChainOf(index, unit),
      ...(warning === null ? {} : { warning }),
    };
  }

  async teamCard(orgId: string, agentId: string): Promise<DirectoryTeamCard | null> {
    const actor = await this.actors.findByRef(orgId, 'agent', agentId);
    if (actor === null) {
      return null;
    }
    const [memberships, index, ownerLinks] = await Promise.all([
      this.memberships.listByActor(orgId, actor.id),
      this.loadIndex(orgId),
      this.actors.listAgentOwners(orgId, [agentId]),
    ]);
    const primary = memberships.find((membership) => membership.isPrimary);
    const unit = primary === undefined ? undefined : index.byId.get(primary.departmentId);
    const ownerLink = ownerLinks.find((link) => link.agentId === agentId);
    const owner =
      ownerLink === undefined || ownerLink.owner === null
        ? null
        : toDirectoryActorRef(ownerLink.owner);
    return {
      actor: toDirectoryActorRef(actor),
      unit: unit === undefined ? null : teamUnitOf(index, unit),
      teammates: unit === undefined ? [] : teammatesOf(index, unit, actor.id),
      parent:
        unit === undefined || unit.parentId === null
          ? null
          : parentTeamUnitOf(index, unit.parentId),
      owner,
      ownerConfigured: ownerLink?.ownerActorId !== null && ownerLink?.ownerActorId !== undefined,
    };
  }

  private async loadIndex(orgId: string): Promise<DirectoryIndex> {
    const [units, memberships, actors] = await Promise.all([
      this.departments.list(orgId),
      this.memberships.listByOrg(orgId),
      this.actors.listAll(orgId),
    ]);
    return {
      orgId,
      units,
      byId: new Map(units.map((unit) => [unit.id, unit] as const)),
      membersByDepartment: groupBy(memberships, (member) => member.departmentId),
      membershipsByActor: groupBy(memberships, (member) => member.actorId),
      actors: new Map(actors.map((actor) => [actor.id, actor] as const)),
    };
  }

  private async ownersOf(index: DirectoryIndex): Promise<Map<string, ActorRecord>> {
    const agentIds = [...index.actors.values()].flatMap((actor) =>
      actor.kind === 'agent' ? [actor.refId] : [],
    );
    const owners = new Map<string, ActorRecord>();
    for (const link of await this.actors.listAgentOwners(index.orgId, agentIds)) {
      if (link.owner !== null) {
        owners.set(link.agentId, link.owner);
      }
    }
    return owners;
  }
}
