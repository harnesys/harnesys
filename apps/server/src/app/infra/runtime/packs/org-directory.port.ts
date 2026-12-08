import { Injectable } from '@harnesys/brix';
import type {
  CapabilityScope,
  DirectoryChart,
  DirectoryChartActor,
  DirectoryChartNode,
  DirectoryChartQuery,
  DirectoryListing,
  DirectoryListQuery,
  DirectoryPort,
  DirectoryTeamCard,
  DirectoryUnitDetail,
  DirectoryUnitMember,
} from 'harnesys';
import type { ActorRecord } from '../../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import type { DepartmentRecord } from '../../../domain/department/department.ts';
import { DepartmentMembershipPort } from '../../../domain/department/department-membership.port.ts';
import { DepartmentRegistryPort } from '../../../domain/department/department-registry.port.ts';
import { IssueAssignmentPort } from '../../../domain/issue/issue-assignment.port.ts';
import { PresencePort } from '../../../domain/presence/presence.port.ts';
import {
  ACTOR_LIMIT,
  actorRowOf,
  type DirectoryIndex,
  type DirectoryOwnerMap,
  groupBy,
  inSubtree,
  leadWarning,
  matchesQuery,
  ownerReportOf,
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

const CHART_DEPTH_LIMIT = 20;

@Injectable()
export class OrgDirectoryPort implements DirectoryPort {
  constructor(
    private readonly actors: ActorDirectoryPort,
    private readonly departments: DepartmentRegistryPort,
    private readonly memberships: DepartmentMembershipPort,
    private readonly presence: PresencePort,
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
    const { ownerHealth, warnings } = ownerReportOf(index, owners);
    return {
      actors: page.map((actor) =>
        actorRowOf(
          index,
          actor,
          owners.get(actor.refId),
          countByActor === null ? null : (countByActor.get(actor.id) ?? 0),
        ),
      ),
      units: units.slice(0, UNIT_LIMIT),
      ownerHealth,
      warnings,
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
          actor: toDirectoryActorRef(index, actor),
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
      lead: leadActor === null ? null : toDirectoryActorRef(index, leadActor),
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
        : toDirectoryActorRef(index, ownerLink.owner);
    return {
      actor: toDirectoryActorRef(index, actor),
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

  async chart(scope: CapabilityScope, query: DirectoryChartQuery): Promise<DirectoryChart> {
    const index = await this.loadIndex(scope.orgId);
    const owners = await this.ownersOf(index);
    return chartOf(index, owners, query);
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
      presence: this.presence.snapshot(orgId),
    };
  }

  private async ownersOf(index: DirectoryIndex): Promise<DirectoryOwnerMap> {
    const agentIds = [...index.actors.values()].flatMap((actor) =>
      actor.kind === 'agent' ? [actor.refId] : [],
    );
    const links = await this.actors.listAgentOwners(index.orgId, agentIds);
    return new Map(links.map((link) => [link.agentId, link]));
  }
}

function chartOf(
  index: DirectoryIndex,
  owners: DirectoryOwnerMap,
  query: DirectoryChartQuery,
): DirectoryChart {
  const scopeRoot =
    query.departmentId === undefined ? null : requireUnit(index, query.departmentId);
  const scope = scopeRoot === null ? null : subtreeIds(index, scopeRoot);
  const scoped = index.units.filter((unit) => scope === null || scope.has(unit.id));
  const childrenByParent = childrenByParentOf(scoped);
  const rootUnits =
    scopeRoot === null ? scoped.filter((unit) => unit.parentId === null) : [scopeRoot];
  rootUnits.sort(byName);
  const includeDelegates = query.includeDelegates === true;
  const included = selectChartNodes(rootUnits, childrenByParent, (unit) =>
    chartNodeOf(index, owners, unit, includeDelegates),
  );
  const roots = attachChildren(rootUnits, included);
  return {
    roots,
    totalUnits: scoped.length,
    truncated: included.size < scoped.length,
  };
}

function childrenByParentOf(scoped: DepartmentRecord[]): Map<string, DepartmentRecord[]> {
  const childrenByParent = new Map<string, DepartmentRecord[]>();
  for (const unit of scoped) {
    if (unit.parentId === null) {
      continue;
    }
    const siblings = childrenByParent.get(unit.parentId) ?? [];
    siblings.push(unit);
    childrenByParent.set(unit.parentId, siblings);
  }
  for (const siblings of childrenByParent.values()) {
    siblings.sort(byName);
  }
  return childrenByParent;
}

function selectChartNodes(
  rootUnits: DepartmentRecord[],
  childrenByParent: Map<string, DepartmentRecord[]>,
  nodeOf: (unit: DepartmentRecord) => DirectoryChartNode,
): Map<string, DirectoryChartNode> {
  const included = new Map<string, DirectoryChartNode>();
  const visited = new Set<string>();
  const queue = rootUnits.map((unit) => ({ unit, depth: 1 }));
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const entry = queue[cursor];
    if (entry === undefined || visited.has(entry.unit.id) || entry.depth > CHART_DEPTH_LIMIT) {
      continue;
    }
    visited.add(entry.unit.id);
    if (included.size >= UNIT_LIMIT) {
      continue;
    }
    included.set(entry.unit.id, nodeOf(entry.unit));
    for (const child of childrenByParent.get(entry.unit.id) ?? []) {
      queue.push({ unit: child, depth: entry.depth + 1 });
    }
  }
  return included;
}

function chartNodeOf(
  index: DirectoryIndex,
  owners: DirectoryOwnerMap,
  unit: DepartmentRecord,
  includeDelegates: boolean,
): DirectoryChartNode {
  const members = index.membersByDepartment.get(unit.id) ?? [];
  let agentCount = 0;
  let agentsWithoutOwner = 0;
  for (const member of members) {
    const actor = index.actors.get(member.actorId);
    if (actor === undefined || actor.kind !== 'agent' || actor.status !== 'active') {
      continue;
    }
    if (includeDelegates || actor.listed) {
      agentCount += 1;
    }
    if (actor.listed && (owners.get(actor.refId)?.ownerActorId ?? null) === null) {
      agentsWithoutOwner += 1;
    }
  }
  const leadMember = members.find((member) => member.role === 'lead');
  const leadActor = leadMember === undefined ? undefined : index.actors.get(leadMember.actorId);
  return {
    id: unit.id,
    name: unit.name,
    kind: unit.kind,
    parentId: unit.parentId,
    lead: leadActor === undefined ? null : toDirectoryChartActor(leadActor),
    memberCount: members.length,
    agentCount,
    agentsWithoutOwner,
    children: [],
  };
}

function attachChildren(
  rootUnits: DepartmentRecord[],
  included: Map<string, DirectoryChartNode>,
): DirectoryChartNode[] {
  const roots = rootUnits.flatMap((unit) => {
    const node = included.get(unit.id);
    return node === undefined ? [] : [node];
  });
  const rootIds = new Set(roots.map((node) => node.id));
  for (const node of included.values()) {
    if (rootIds.has(node.id)) {
      continue;
    }
    const parent = node.parentId === null ? undefined : included.get(node.parentId);
    if (parent === undefined) {
      roots.push(node);
      rootIds.add(node.id);
    } else {
      parent.children.push(node);
    }
  }
  roots.sort(byName);
  for (const node of included.values()) {
    node.children.sort(byName);
  }
  return roots;
}

function toDirectoryChartActor(actor: ActorRecord): DirectoryChartActor {
  return {
    id: actor.id,
    kind: actor.kind,
    displayName: actor.displayName,
    status: actor.status,
    agentId: actor.kind === 'agent' ? actor.refId : null,
  };
}

function byName(left: { name: string }, right: { name: string }): number {
  return left.name.localeCompare(right.name);
}
