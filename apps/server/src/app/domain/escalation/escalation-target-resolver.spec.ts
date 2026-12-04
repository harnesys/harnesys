import { describe, expect, test } from 'bun:test';
import type { ActorRecord } from '../actor/actor.ts';
import type { AgentRecord } from '../agent/agent.ts';
import type { DepartmentMemberRecord, DepartmentRecord } from '../department/department.ts';
import type { EscalationSubjectCandidate } from './escalation.ts';
import type { EscalationDirectorySnapshot } from './escalation-target-resolver.ts';
import { resolveEscalationTargets } from './escalation-target-resolver.ts';

const NOW = '2026-12-03T12:00:00.000Z';

function actor(
  id: string,
  kind: 'user' | 'agent',
  status: 'active' | 'inactive' | 'departed' = 'active',
): ActorRecord {
  return {
    id,
    orgId: 'org-1',
    kind,
    refId: id,
    displayName: id,
    handle: id,
    avatar: null,
    color: null,
    status,
    listed: true,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function unit(id: string, parentId: string | null): DepartmentRecord {
  return {
    id,
    orgId: 'org-1',
    name: id,
    kind: 'department',
    description: '',
    parentId,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function membership(
  departmentId: string,
  actorId: string,
  role: 'lead' | 'deputy' | 'member',
  isPrimary = false,
): DepartmentMemberRecord {
  return { orgId: 'org-1', departmentId, actorId, role, isPrimary, joinedAt: NOW };
}

function agent(id: string, ownerActorId: string | null): AgentRecord {
  return {
    id,
    orgId: 'org-1',
    name: id,
    role: 'worker',
    instructions: '',
    modelId: 'model-1',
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
    defaultWorkspaceRef: null,
    config: {},
    hooks: [],
    createdAt: NOW,
    updatedAt: NOW,
  };
}

const snapshot: EscalationDirectorySnapshot = {
  actors: [
    actor('agent-lead', 'agent'),
    actor('human-parent', 'user'),
    actor('agent-assignee', 'agent'),
    actor('owner', 'user'),
    actor('member', 'user'),
  ],
  departments: [unit('child', 'root'), unit('root', null)],
  memberships: [
    membership('child', 'agent-lead', 'lead'),
    membership('root', 'human-parent', 'lead'),
    membership('root', 'owner', 'member'),
    membership('root', 'member', 'member'),
  ],
  agents: [agent('agent-assignee', 'owner'), agent('agent-lead', null)],
  orgRoleActorIds: { owner: ['owner'], admin: ['owner'] },
};

const issueSubject: EscalationSubjectCandidate = {
  subjectKind: 'issue',
  subjectId: 'issue-1',
  anchorAt: NOW,
  owningDepartmentId: 'child',
  assigneeActorId: 'agent-assignee',
  responsibleAgentId: null,
};

describe('escalation target resolver', () => {
  test('accountable chains skip agent leads and use the human parent lead', () => {
    const resolution = resolveEscalationTargets({
      snapshot,
      target: { kind: 'subject-lead' },
      subject: issueSubject,
      mode: 'accountable',
    });
    expect(resolution.actors.map((row) => row.id)).toEqual(['human-parent']);
  });

  test('any mode assignment targets may use an agent lead', () => {
    const resolution = resolveEscalationTargets({
      snapshot,
      target: { kind: 'subject-lead' },
      subject: issueSubject,
      mode: 'any',
    });
    expect(resolution.actors.map((row) => row.id)).toEqual(['agent-lead']);
  });

  test('lead-chain fans out the accountable leads up the chain', () => {
    const resolution = resolveEscalationTargets({
      snapshot,
      target: { kind: 'lead-chain' },
      subject: issueSubject,
      mode: 'accountable',
    });
    expect(resolution.actors.map((row) => row.id)).toEqual(['human-parent']);
  });

  test('an agent assignee resolves its owner; unit members resolve active people', () => {
    expect(
      resolveEscalationTargets({
        snapshot,
        target: { kind: 'assignee' },
        subject: issueSubject,
        mode: 'accountable',
      }).actors.map((row) => row.id),
    ).toEqual(['owner']);
    expect(
      resolveEscalationTargets({
        snapshot,
        target: { kind: 'department-members', departmentId: 'root' },
        subject: issueSubject,
        mode: 'accountable',
      })
        .actors.map((row) => row.id)
        .sort(),
    ).toEqual(['human-parent', 'member', 'owner']);
  });

  test('an agent assignee without an active owner names org_agent_owner_set instead of falling back', () => {
    const resolution = resolveEscalationTargets({
      snapshot: {
        ...snapshot,
        agents: [agent('agent-assignee', null), agent('agent-lead', null)],
      },
      target: { kind: 'assignee' },
      subject: issueSubject,
      mode: 'accountable',
    });
    expect(resolution.actors).toEqual([]);
    expect(resolution.reason).toContain('org_agent_owner_set (agentId: agent-assignee)');
  });

  test('a subject without an owning unit records a reason instead of a silent empty', () => {
    const resolution = resolveEscalationTargets({
      snapshot,
      target: { kind: 'subject-lead' },
      subject: { ...issueSubject, owningDepartmentId: null },
      mode: 'accountable',
    });
    expect(resolution.actors).toEqual([]);
    expect(resolution.reason).toContain('no owning unit');
  });
});
