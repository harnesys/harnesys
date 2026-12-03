import { describe, expect, test } from 'bun:test';
import type { ActorStatus, DepartmentMemberRole } from '@harnesys/contracts';
import type { ActorRecord } from '../actor/actor.ts';
import type { AgentRecord } from '../agent/agent.ts';
import type { DepartmentMemberRecord, DepartmentRecord } from '../department/department.ts';
import {
  assigneeKindOf,
  type RuleDirectorySnapshot,
  resolveRuleAssignTarget,
  resolveRuleNotifyTargets,
  ruleAuthorActorId,
} from './rule-targets.ts';

const NOW = '2026-01-01T00:00:00.000Z';

function actor(id: string, kind: 'user' | 'agent', status: ActorStatus = 'active'): ActorRecord {
  return {
    id,
    orgId: 'org-1',
    kind,
    refId: `${kind}-${id}`,
    displayName: id,
    handle: null,
    avatar: null,
    color: null,
    status,
    listed: true,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function agent(id: string, ownerActorId: string | null = null): AgentRecord {
  return {
    id: `agent-${id}`,
    orgId: 'org-1',
    name: id,
    role: 'coder',
    instructions: '',
    modelId: 'model',
    budgetUsdDaily: null,
    level: 'top',
    parentId: null,
    departmentId: null,
    ownerActorId,
    executionProfileId: null,
    status: 'active',
    sharedSourceIds: [],
    sourceLevels: {},
    secretNames: [],
    skills: [],
    mcpServers: [],
    enabledPlugins: {},
    defaultModeId: null,
    defaultRunDirectory: null,
    config: {},
    hooks: [],
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function unit(id: string, parentId: string | null = null): DepartmentRecord {
  return {
    id,
    orgId: 'org-1',
    name: id,
    kind: 'team',
    description: '',
    parentId,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function member(
  departmentId: string,
  actorId: string,
  role: DepartmentMemberRole,
  isPrimary = false,
): DepartmentMemberRecord {
  return { orgId: 'org-1', departmentId, actorId, role, isPrimary, joinedAt: NOW };
}

const humanLead = actor('human-lead', 'user');
const agentLead = actor('agent-lead', 'agent');
const person = actor('person', 'user');
const coder = actor('coder', 'agent');
const departed = actor('departed', 'user', 'departed');
const inactive = actor('inactive', 'agent', 'inactive');

function snapshot(overrides: Partial<RuleDirectorySnapshot> = {}): RuleDirectorySnapshot {
  return {
    actors: [humanLead, agentLead, person, coder, departed, inactive],
    agents: [agent('lead'), agent('coder', person.id), agent('inactive')],
    departments: [unit('team', 'division'), unit('division')],
    memberships: [
      member('team', humanLead.id, 'lead'),
      member('team', agentLead.id, 'deputy'),
      member('team', coder.id, 'member', true),
      member('division', person.id, 'lead'),
      member('division', departed.id, 'member', true),
    ],
    orgRoleActorIds: { owner: [humanLead.id], admin: [person.id] },
    ...overrides,
  };
}

describe('resolveRuleAssignTarget', () => {
  test('actor target accepts an active agent and rejects departed or inactive actors', () => {
    const active = resolveRuleAssignTarget({
      snapshot: snapshot(),
      target: { kind: 'actor', actorId: coder.id },
      assigneeActorId: null,
    });
    expect(active.actor?.id).toBe(coder.id);
    expect(active.reason).toBeNull();

    expect(
      resolveRuleAssignTarget({
        snapshot: snapshot(),
        target: { kind: 'actor', actorId: departed.id },
        assigneeActorId: null,
      }).reason,
    ).toBe('departed-target');
    expect(
      resolveRuleAssignTarget({
        snapshot: snapshot(),
        target: { kind: 'actor', actorId: inactive.id },
        assigneeActorId: null,
      }).reason,
    ).toBe('unsupported-target');
  });

  test('department-lead in any mode can resolve an agent lead; accountable notify skips it', () => {
    const assign = resolveRuleAssignTarget({
      snapshot: snapshot(),
      target: { kind: 'department-lead', departmentId: 'team' },
      assigneeActorId: null,
    });
    expect(assign.actor?.id).toBe(humanLead.id);

    const noLead = resolveRuleAssignTarget({
      snapshot: snapshot({
        memberships: [member('team', agentLead.id, 'lead')],
      }),
      target: { kind: 'department-lead', departmentId: 'team' },
      assigneeActorId: null,
    });
    expect(noLead.actor?.id).toBe(agentLead.id);

    const notify = resolveRuleNotifyTargets({
      snapshot: snapshot({
        memberships: [member('team', agentLead.id, 'lead')],
      }),
      target: { targetKind: 'department-lead', departmentId: 'team' },
      context: { assigneeActorId: null, authorActorId: null },
    });
    expect(notify.actors).toEqual([]);
    expect(notify.reason).toBe('unresolved-target');
  });

  test('assignee-department-lead resolves the assignee primary unit lead', () => {
    const resolution = resolveRuleAssignTarget({
      snapshot: snapshot(),
      target: { kind: 'assignee-department-lead' },
      assigneeActorId: coder.id,
    });
    expect(resolution.actor?.id).toBe(humanLead.id);

    const missing = resolveRuleAssignTarget({
      snapshot: snapshot(),
      target: { kind: 'assignee-department-lead' },
      assigneeActorId: person.id,
    });
    expect(missing.actor).toBeNull();
    expect(missing.reason).toBe('unresolved-target');
  });
});

describe('resolveRuleNotifyTargets', () => {
  test('assignee notifies the human assignee or the agent owner', () => {
    const human = resolveRuleNotifyTargets({
      snapshot: snapshot(),
      target: { targetKind: 'assignee' },
      context: { assigneeActorId: person.id, authorActorId: null },
    });
    expect(human.actors.map((row) => row.id)).toEqual([person.id]);

    const owner = resolveRuleNotifyTargets({
      snapshot: snapshot(),
      target: { targetKind: 'assignee' },
      context: { assigneeActorId: coder.id, authorActorId: null },
    });
    expect(owner.actors.map((row) => row.id)).toEqual([person.id]);
  });

  test('department-members and org-role resolve active people only', () => {
    const members = resolveRuleNotifyTargets({
      snapshot: snapshot({
        memberships: [
          member('team', person.id, 'member'),
          member('team', departed.id, 'member'),
          member('team', agentLead.id, 'member'),
        ],
      }),
      target: { targetKind: 'department-members', departmentId: 'team' },
      context: { assigneeActorId: null, authorActorId: null },
    });
    expect(members.actors.map((row) => row.id)).toEqual([person.id]);

    const owners = resolveRuleNotifyTargets({
      snapshot: snapshot(),
      target: { targetKind: 'org-role', role: 'owner' },
      context: { assigneeActorId: null, authorActorId: null },
    });
    expect(owners.actors.map((row) => row.id)).toEqual([humanLead.id]);
  });

  test('author resolves the rule creator and deprecated departed targets are explicit', () => {
    const author = resolveRuleNotifyTargets({
      snapshot: snapshot(),
      target: { targetKind: 'author' },
      context: { assigneeActorId: null, authorActorId: person.id },
    });
    expect(author.actors.map((row) => row.id)).toEqual([person.id]);

    const departedAuthor = resolveRuleNotifyTargets({
      snapshot: snapshot(),
      target: { targetKind: 'author' },
      context: { assigneeActorId: null, authorActorId: departed.id },
    });
    expect(departedAuthor.reason).toBe('departed-target');
  });
});

describe('ruleAuthorActorId and assigneeKindOf', () => {
  test('prefers the stored actor and falls back to the mapped user id', () => {
    expect(
      ruleAuthorActorId(snapshot(), { createdByActorId: person.id, createdByUserId: null }),
    ).toBe(person.id);
    expect(
      ruleAuthorActorId(snapshot(), { createdByActorId: null, createdByUserId: 'user-person' }),
    ).toBe(person.id);
    expect(
      ruleAuthorActorId(snapshot(), { createdByActorId: 'missing', createdByUserId: null }),
    ).toBeNull();
  });

  test('reports user, agent and none', () => {
    expect(assigneeKindOf(snapshot(), person.id)).toBe('user');
    expect(assigneeKindOf(snapshot(), coder.id)).toBe('agent');
    expect(assigneeKindOf(snapshot(), null)).toBe('none');
    expect(assigneeKindOf(snapshot(), 'missing')).toBe('none');
  });
});
