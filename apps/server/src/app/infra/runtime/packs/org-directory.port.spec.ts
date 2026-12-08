import { describe, expect, test } from 'bun:test';
import type { CapabilityScope, DirectoryChartNode } from 'harnesys';
import { MemoryActorStore } from '../../../application/actors/actor-directory.fixture.ts';
import {
  FakeDepartments,
  FakeMemberships,
} from '../../../application/departments/department-membership.fixture.ts';
import type { ActorRecord } from '../../../domain/actor/actor.ts';
import { IssueAssignmentPort } from '../../../domain/issue/issue-assignment.port.ts';
import type { OpenAssignmentCount } from '../../../domain/issue/issue-assignment.ts';
import { OrgDirectoryPort } from './org-directory.port.ts';

const ORG = 'org-1';
const NOW = '2026-01-01T00:00:00.000Z';
const SCOPE: CapabilityScope = {
  orgId: ORG,
  agentId: 'agent-1',
  sourceIds: [],
  threadId: 'thread-1',
};

function actor(
  id: string,
  kind: 'user' | 'agent',
  displayName: string,
  listed = true,
): ActorRecord {
  return {
    id,
    orgId: ORG,
    kind,
    refId: kind === 'agent' ? id.replace('actor-', 'agent-') : id.replace('actor-', 'user-'),
    displayName,
    handle: displayName.toLowerCase().replace(' ', '-'),
    avatar: null,
    color: null,
    status: 'active',
    listed,
    lastSeenAt: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function unit(id: string, name: string, parentId: string | null = null) {
  return {
    id,
    orgId: ORG,
    name,
    kind: 'team' as const,
    description: '',
    parentId,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function harness(assignments?: IssueAssignmentPort) {
  const actors = new MemoryActorStore();
  const departments = new FakeDepartments();
  const memberships = new FakeMemberships();
  const calls = { actors: 0, owners: 0 };
  const listAll = actors.listAll.bind(actors);
  actors.listAll = async (orgId) => {
    calls.actors += 1;
    return listAll(orgId);
  };
  const listAgentOwners = actors.listAgentOwners.bind(actors);
  actors.listAgentOwners = async (orgId, agentIds) => {
    calls.owners += 1;
    return listAgentOwners(orgId, agentIds);
  };
  const presence = {
    snapshot: () => ({ available: true, onlineActorIds: new Set<string>() }),
  };
  return {
    actors,
    departments,
    memberships,
    calls,
    directory: new OrgDirectoryPort(
      actors,
      departments,
      memberships,
      presence as never,
      assignments,
    ),
  };
}

class FakeAssignments extends IssueAssignmentPort {
  constructor(private readonly counts: Record<string, number> = {}) {
    super();
  }

  async countOpenAssignments(
    _orgId: string,
    actorIds: readonly string[],
  ): Promise<OpenAssignmentCount[]> {
    return actorIds.flatMap((actorId) => {
      const count = this.counts[actorId] ?? 0;
      return count === 0 ? [] : [{ actorId, count }];
    });
  }

  async write(): Promise<never> {
    throw new Error('unused');
  }

  async listByIssue(): Promise<never[]> {
    return [];
  }
}

async function seed(context: ReturnType<typeof harness>) {
  const reviewer = actor('actor-reviewer', 'agent', 'Reviewer');
  const coder = actor('actor-coder', 'agent', 'Coder');
  const helper = actor('actor-helper', 'agent', 'Shadow Helper', false);
  const anna = actor('actor-anna', 'user', 'Anna Petrova');
  context.actors.rows.set(`${ORG}:agent:agent-reviewer`, reviewer);
  context.actors.rows.set(`${ORG}:agent:agent-coder`, coder);
  context.actors.rows.set(`${ORG}:agent:agent-helper`, helper);
  context.actors.rows.set(`${ORG}:user:user-anna`, anna);
  context.actors.agentOwners.set('agent-reviewer', anna);
  context.departments.rows = [
    { ...unit('u-platform', 'Platform'), parentId: 'u-eng' },
    unit('u-eng', 'Engineering'),
  ];
  context.memberships.rows = [
    member('u-platform', reviewer.id, 'member', false),
    member('u-platform', coder.id, 'member', false),
    member('u-platform', helper.id, 'member', false),
    member('u-platform', anna.id, 'lead', true),
    member('u-eng', anna.id, 'member', false),
  ];
  return { reviewer, coder, helper, anna };
}

function member(
  departmentId: string,
  actorId: string,
  role: 'lead' | 'deputy' | 'member',
  isPrimary: boolean,
) {
  return { orgId: ORG, departmentId, actorId, role, isPrimary, joinedAt: NOW };
}

describe('OrgDirectoryPort', () => {
  test('lists active listed actors with units, owner and open assignment counts', async () => {
    const context = harness(new FakeAssignments({ 'actor-reviewer': 2, 'actor-anna': 1 }));
    await seed(context);
    const listing = await context.directory.list(SCOPE, {});
    expect(listing.actors.map((row) => row.displayName).sort()).toEqual([
      'Anna Petrova',
      'Coder',
      'Reviewer',
    ]);
    const reviewer = listing.actors.find((row) => row.displayName === 'Reviewer');
    const coder = listing.actors.find((row) => row.displayName === 'Coder');
    const anna = listing.actors.find((row) => row.displayName === 'Anna Petrova');
    expect(reviewer?.units).toEqual([
      { id: 'u-platform', name: 'Platform', role: 'member', isPrimary: false },
    ]);
    expect(reviewer?.agentId).toBe('agent-reviewer');
    expect(anna?.agentId).toBeNull();
    expect(reviewer?.owner?.displayName).toBe('Anna Petrova');
    expect(reviewer?.ownerActorId).toBe(anna?.id);
    expect(coder?.ownerActorId).toBeNull();
    expect(reviewer?.openAssignments).toBe(2);
    expect(anna?.openAssignments).toBe(1);
    expect(coder?.openAssignments).toBe(0);
    expect(listing.ownerHealth).toEqual({
      activePeople: 1,
      agentsWithoutOwner: 1,
      agentsWithUnresolvedOwner: 0,
    });
    expect(listing.warnings).toHaveLength(1);
    expect(listing.warnings[0]).toContain('org_agent_owner_set');
    expect(listing.warnings[0]).toContain('agent-coder');
    expect(listing.warnings[0]).toContain('single-person owner backfill');
    expect(listing.units.find((row) => row.id === 'u-platform')?.lead?.displayName).toBe(
      'Anna Petrova',
    );
    const withDelegates = await context.directory.list(SCOPE, { includeDelegates: true });
    expect(withDelegates.actors.map((row) => row.displayName)).toContain('Shadow Helper');
  });

  test('keeps openAssignments null when assignment counting is unavailable', async () => {
    const context = harness();
    await seed(context);
    const listing = await context.directory.list(SCOPE, {});
    expect(listing.actors.every((row) => row.openAssignments === null)).toBe(true);
  });

  test('rejects an unknown unit with an actionable directory hint', async () => {
    const context = harness();
    await seed(context);
    await expect(context.directory.list(SCOPE, { departmentId: 'missing' })).rejects.toThrow(
      'Call org_directory to list units',
    );
    await expect(context.directory.getUnit(SCOPE, 'missing')).rejects.toThrow(
      'retry with a valid departmentId',
    );
  });

  test('team card uses the primary unit and excludes delegates', async () => {
    const context = harness();
    const seeded = await seed(context);
    context.memberships.rows = context.memberships.rows.map((row) =>
      row.actorId === seeded.reviewer.id ? { ...row, isPrimary: true } : row,
    );
    const card = await context.directory.teamCard(ORG, 'agent-reviewer');
    expect(card?.unit?.name).toBe('Platform');
    expect(card?.unit?.lead?.displayName).toBe('Anna Petrova');
    expect(card?.teammates.map((entry) => entry.actor.displayName)).toEqual([
      'Anna Petrova',
      'Coder',
    ]);
    expect(card?.parent?.name).toBe('Engineering');
    expect(card?.owner?.displayName).toBe('Anna Petrova');
  });

  test('charts nested units with leads, counts and owners from one index load', async () => {
    const context = harness();
    const seeded = await seed(context);
    context.memberships.rows.push(member('u-eng', seeded.reviewer.id, 'lead', false));
    const chart = await context.directory.chart(SCOPE, {});
    expect(chart.totalUnits).toBe(2);
    expect(chart.truncated).toBe(false);
    const engineering = chart.roots[0];
    expect(engineering?.name).toBe('Engineering');
    expect(engineering?.lead).toMatchObject({
      displayName: 'Reviewer',
      kind: 'agent',
      agentId: 'agent-reviewer',
    });
    expect(engineering?.children.map((node) => node.name)).toEqual(['Platform']);
    const platform = engineering?.children[0];
    expect(platform).toMatchObject({
      lead: { displayName: 'Anna Petrova', kind: 'user', agentId: null },
      memberCount: 4,
      agentCount: 2,
      agentsWithoutOwner: 1,
    });
    expect(platform?.lead).not.toHaveProperty('handle');
    expect(context.calls).toEqual({ actors: 1, owners: 1 });

    const withDelegates = await context.directory.chart(SCOPE, { includeDelegates: true });
    expect(withDelegates.roots[0]?.children[0]?.agentCount).toBe(3);
    expect(withDelegates.roots[0]?.children[0]?.agentsWithoutOwner).toBe(1);
    expect(context.calls).toEqual({ actors: 2, owners: 2 });
  });

  test('limits the chart to the requested subtree', async () => {
    const context = harness();
    await seed(context);
    context.departments.rows.push(unit('u-web', 'Web', 'u-platform'));
    context.departments.rows.push(unit('u-sales', 'Sales'));
    const chart = await context.directory.chart(SCOPE, { departmentId: 'u-platform' });
    expect(chart.totalUnits).toBe(2);
    expect(chart.truncated).toBe(false);
    expect(chart.roots.map((node) => node.name)).toEqual(['Platform']);
    expect(chart.roots[0]?.parentId).toBe('u-eng');
    expect(chart.roots[0]?.children.map((node) => node.name)).toEqual(['Web']);
    await expect(context.directory.chart(SCOPE, { departmentId: 'missing' })).rejects.toThrow(
      'retry with a valid departmentId',
    );
  });

  test('reports owner health and warnings across the whole org', async () => {
    const context = harness();
    await seed(context);
    const ivan = actor('actor-ivan', 'user', 'Ivan Petrov');
    const inactive = actor('actor-owner', 'user', 'Old Owner');
    inactive.status = 'inactive';
    context.actors.rows.set(`${ORG}:user:user-ivan`, ivan);
    context.actors.rows.set(`${ORG}:user:user-owner`, inactive);
    context.actors.agentOwners.set('agent-coder', inactive);
    for (let index = 0; index < 100; index += 1) {
      const filler = actor(
        `actor-filler-${index}`,
        'agent',
        `Filler ${String(index).padStart(3, '0')}`,
      );
      context.actors.rows.set(`${ORG}:agent:agent-filler-${index}`, filler);
    }
    const listing = await context.directory.list(SCOPE, {});
    expect(listing.actors).toHaveLength(100);
    expect(listing.truncated).toBe(true);
    expect(listing.ownerHealth).toEqual({
      activePeople: 2,
      agentsWithoutOwner: 100,
      agentsWithUnresolvedOwner: 1,
    });
    expect(
      listing.warnings.some(
        (warning) =>
          warning.includes('org_agent_owner_set') &&
          warning.includes('agentId') &&
          warning.includes('multi-person') &&
          warning.includes('skipped'),
      ),
    ).toBe(true);
    expect(
      listing.warnings.some(
        (warning) =>
          warning.includes('missing, inactive, departed or not a person') &&
          warning.includes('agentId') &&
          warning.includes('agent-coder'),
      ),
    ).toBe(true);
  });

  test('caps the chart at 200 units and depth 20', async () => {
    const wide = harness();
    for (let index = 0; index < 201; index += 1) {
      wide.departments.rows.push(unit(`u-${index}`, `Unit ${String(index).padStart(3, '0')}`));
    }
    const wideChart = await wide.directory.chart(SCOPE, {});
    expect(wideChart.totalUnits).toBe(201);
    expect(wideChart.truncated).toBe(true);
    expect(countChartNodes(wideChart.roots)).toBe(200);

    const deep = harness();
    for (let index = 0; index < 22; index += 1) {
      deep.departments.rows.push(
        unit(
          `d-${index}`,
          `Level ${String(index).padStart(2, '0')}`,
          index === 0 ? null : `d-${index - 1}`,
        ),
      );
    }
    const deepChart = await deep.directory.chart(SCOPE, {});
    expect(deepChart.totalUnits).toBe(22);
    expect(deepChart.truncated).toBe(true);
    expect(countChartNodes(deepChart.roots)).toBe(20);
    expect(hasChartNode(deepChart.roots, 'd-19')).toBe(true);
    expect(hasChartNode(deepChart.roots, 'd-20')).toBe(false);
  });
});

function countChartNodes(nodes: DirectoryChartNode[]): number {
  return nodes.reduce((total, node) => total + 1 + countChartNodes(node.children), 0);
}

function hasChartNode(nodes: DirectoryChartNode[], id: string): boolean {
  return nodes.some((node) => node.id === id || hasChartNode(node.children, id));
}
