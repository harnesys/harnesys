import { describe, expect, test } from 'bun:test';
import type { CapabilityScope } from 'harnesys';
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
  return {
    actors,
    departments,
    memberships,
    directory: new OrgDirectoryPort(actors, departments, memberships, assignments),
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
    expect(reviewer?.owner?.displayName).toBe('Anna Petrova');
    expect(reviewer?.openAssignments).toBe(2);
    expect(anna?.openAssignments).toBe(1);
    expect(coder?.openAssignments).toBe(0);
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
});
