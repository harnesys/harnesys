import { describe, expect, test } from 'bun:test';
import type { DepartmentMemberRole } from '@harnesys/contracts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import type { DepartmentMemberRecord } from '../../domain/department/department.ts';
import { DepartmentMembershipPort } from '../../domain/department/department-membership.port.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { MemoryActorStore, NullActorLogger } from '../actors/actor-directory.fixture.ts';
import { AssignmentNotifier } from './assignment-notifier.ts';
import { issueRecord } from './dispatch-issue-execution.fakes.ts';

const ORG = 'org-1';
const NOW = '2026-01-01T00:00:00.000Z';

class MemoryMemberships extends DepartmentMembershipPort {
  constructor(private readonly rows: DepartmentMemberRecord[]) {
    super();
  }
  async listByOrg(): Promise<DepartmentMemberRecord[]> {
    return this.rows;
  }
  async listByDepartment(_orgId: string, departmentId: string): Promise<DepartmentMemberRecord[]> {
    return this.rows.filter((row) => row.departmentId === departmentId);
  }
  async listByActor(_orgId: string, actorId: string): Promise<DepartmentMemberRecord[]> {
    return this.rows.filter((row) => row.actorId === actorId);
  }
  async find(): Promise<null> {
    return null;
  }
  async upsert(): Promise<never> {
    throw new Error('not used');
  }
  async update(): Promise<null> {
    return null;
  }
  async remove(): Promise<void> {}
}

function actor(id: string, kind: 'user' | 'agent'): ActorRecord {
  return {
    id,
    orgId: ORG,
    kind,
    refId: id,
    displayName: id,
    handle: null,
    avatar: null,
    color: null,
    status: 'active',
    listed: true,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function membership(
  departmentId: string,
  actorId: string,
  role: DepartmentMemberRole,
  isPrimary = false,
): DepartmentMemberRecord {
  return { orgId: ORG, departmentId, actorId, role, isPrimary, joinedAt: NOW };
}

function board(id: string, departmentId: string | null): IssueBoardRecord {
  return {
    id,
    orgId: ORG,
    name: id,
    description: '',
    color: '#000000',
    icon: 'box',
    status: 'active',
    departmentId,
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    statuses: [],
    rules: [],
  };
}

function issue(id: string, boardId: string, title: string) {
  return issueRecord({
    id,
    boardId,
    title,
    statusKey: 'todo',
    assigneeAgentId: null,
    assigneeActorId: 'actor-person',
    assignee: null,
  });
}

describe('AssignmentNotifier.departed', () => {
  test('groups cards by the owning-unit human lead and falls back to the assignee primary unit', async () => {
    const departedActor = actor('actor-person', 'user');
    const unitLead = actor('actor-unit-lead', 'user');
    const primaryLead = actor('actor-primary-lead', 'user');
    const actors = new MemoryActorStore();
    actors.rows.set(departedActor.id, departedActor);
    actors.rows.set(unitLead.id, unitLead);
    actors.rows.set(primaryLead.id, primaryLead);
    const memberships = new MemoryMemberships([
      membership('unit-board', unitLead.id, 'lead'),
      membership('unit-primary', primaryLead.id, 'lead'),
      membership('unit-primary', departedActor.id, 'member', true),
    ]);
    const boards = {
      findById: async (_orgId: string, boardId: string) =>
        boardId === 'board-unit' ? board('board-unit', 'unit-board') : board(boardId, null),
    } as never;
    const calls: Array<{ title: string; text: string; recipientActorIds: readonly string[] }> = [];
    const notifications = {
      notify: async (input: {
        title: string;
        text: string;
        recipientActorIds: readonly string[];
      }) => {
        calls.push(input);
        return {
          delivered: input.recipientActorIds.length,
          duplicates: 0,
          failed: 0,
          truncated: false,
          orgNotice: false,
        };
      },
    };
    const notifier = new AssignmentNotifier(
      actors,
      memberships,
      boards,
      notifications as never,
      new NullActorLogger(),
    );
    const issues = [
      issue('issue-1', 'board-unit', 'One'),
      issue('issue-2', 'board-unit', 'Two'),
      issue('issue-3', 'board-plain', 'Three'),
    ];
    await notifier.departed(
      ORG,
      departedActor.id,
      issues,
      issues.map((row) => row.id),
    );

    expect(calls).toHaveLength(2);
    const byLead = new Map(calls.map((call) => [call.recipientActorIds[0], call]));
    expect(byLead.get(unitLead.id)?.title).toBe('actor-person left; 2 issues unassigned');
    expect(byLead.get(unitLead.id)?.text).toContain('“One”');
    expect(byLead.get(unitLead.id)?.text).toContain('“Two”');
    expect(byLead.get(primaryLead.id)?.title).toBe('actor-person left; 1 issue unassigned');
    expect(byLead.get(primaryLead.id)?.text).toContain('“Three”');
  });

  test('one notification per lead even when the same lead owns several cards', async () => {
    const departedActor = actor('actor-person', 'user');
    const lead = actor('actor-lead', 'user');
    const actors = new MemoryActorStore();
    actors.rows.set(departedActor.id, departedActor);
    actors.rows.set(lead.id, lead);
    const memberships = new MemoryMemberships([membership('unit', lead.id, 'lead')]);
    const boards = {
      findById: async () => board('board-1', 'unit'),
    } as never;
    const calls: unknown[] = [];
    const notifications = {
      notify: async (input: unknown) => {
        calls.push(input);
        return {
          delivered: 1,
          duplicates: 0,
          failed: 0,
          truncated: false,
          orgNotice: false,
        };
      },
    };
    const notifier = new AssignmentNotifier(
      actors,
      memberships,
      boards,
      notifications as never,
      new NullActorLogger(),
    );
    const issues = [issue('issue-1', 'board-1', 'One'), issue('issue-2', 'board-1', 'Two')];
    await notifier.departed(
      ORG,
      departedActor.id,
      issues,
      issues.map((row) => row.id),
    );
    expect(calls).toHaveLength(1);
  });
});
