import { describe, expect, test } from 'bun:test';
import type { EscalationStepInput } from '@harnesys/contracts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type {
  DepartmentMemberRecord,
  DepartmentRecord,
} from '../../domain/department/department.ts';
import type {
  EscalationPolicyRecord,
  EscalationStepRecord,
  EscalationSubjectCandidate,
} from '../../domain/escalation/escalation.ts';
import type { EscalationDirectorySnapshot } from '../../domain/escalation/escalation-target-resolver.ts';
import { EscalationTargetsService } from './escalation-targets.service.ts';
import { PreviewEscalationPolicyUseCase } from './preview-escalation-policy.use-case.ts';

const NOW = '2026-12-03T12:00:00.000Z';

function actor(id: string, kind: 'user' | 'agent'): ActorRecord {
  return {
    id,
    orgId: 'org-1',
    kind,
    refId: id,
    displayName: id,
    handle: id,
    avatar: null,
    color: null,
    status: 'active',
    listed: true,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function unit(id: string): DepartmentRecord {
  return {
    id,
    orgId: 'org-1',
    name: id,
    kind: 'department',
    description: '',
    parentId: null,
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

function agent(id: string, ownerActorId: string): AgentRecord {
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
    config: {},
    hooks: [],
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function step(id: string, input: EscalationStepInput, position: number): EscalationStepRecord {
  return { id, orgId: 'org-1', policyId: 'policy-1', position, ...input };
}

function policy(event: 'issue.unassigned' | 'approval.pending', steps: EscalationStepRecord[]) {
  return {
    id: 'policy-1',
    orgId: 'org-1',
    departmentId: null,
    name: 'Policy',
    event,
    enabled: true,
    effectiveFrom: NOW,
    createdAt: NOW,
    updatedAt: NOW,
    steps,
  } satisfies EscalationPolicyRecord;
}

function targetsOf(snapshot: EscalationDirectorySnapshot) {
  return new EscalationTargetsService({ snapshot: async () => snapshot } as never);
}

describe('PreviewEscalationPolicyUseCase', () => {
  test('without issueId static targets resolve while subject-dependent targets need a subject', async () => {
    const lead = actor('actor-lead', 'user');
    const snapshot: EscalationDirectorySnapshot = {
      actors: [lead],
      departments: [unit('unit-1'), unit('unit-empty')],
      memberships: [membership('unit-1', lead.id, 'lead')],
      agents: [],
      orgRoleActorIds: { owner: [], admin: [] },
    };
    const steps = [
      step(
        'step-assignee',
        { afterMinutes: 1, target: { kind: 'assignee' }, action: { kind: 'notify' } },
        0,
      ),
      step(
        'step-lead',
        {
          afterMinutes: 2,
          target: { kind: 'department-lead', departmentId: 'unit-1' },
          action: { kind: 'notify' },
        },
        1,
      ),
      step(
        'step-missing',
        {
          afterMinutes: 3,
          target: { kind: 'department-lead', departmentId: 'unit-empty' },
          action: { kind: 'notify' },
        },
        2,
      ),
      step(
        'step-status',
        {
          afterMinutes: 4,
          target: { kind: 'actor', actorId: lead.id },
          action: { kind: 'set_status', statusKey: 'done' },
        },
        3,
      ),
    ];
    const useCase = new PreviewEscalationPolicyUseCase(
      { requirePolicy: async () => policy('issue.unassigned', steps) } as never,
      targetsOf(snapshot),
      { previewCandidate: async () => null } as never,
    );
    const response = await useCase.execute({ orgId: 'org-1', policyId: 'policy-1' });
    expect(response.subject).toBeNull();
    expect(response.steps.map((row) => row.status)).toEqual([
      'subject-required',
      'resolved',
      'unresolved',
      'resolved',
    ]);
    expect(response.steps[0]?.targets).toEqual([]);
    expect(response.steps[0]?.reason).toContain('pass issueId');
    expect(response.steps[0]?.reason).not.toContain('has no assignee');
    expect(response.steps[1]?.targets.map((row) => row.id)).toEqual([lead.id]);
    expect(response.steps[2]?.reason).toContain('no active person lead');
  });

  test('an issueId resolves the real assignee, owner and owning-unit leads', async () => {
    const owner = actor('actor-owner', 'user');
    const lead = actor('actor-lead', 'user');
    const assignee = { ...actor('actor-assignee', 'agent'), refId: 'agent-1' };
    const snapshot: EscalationDirectorySnapshot = {
      actors: [owner, lead, assignee],
      departments: [unit('unit-1')],
      memberships: [
        membership('unit-1', assignee.id, 'member', true),
        membership('unit-1', lead.id, 'lead'),
      ],
      agents: [agent('agent-1', owner.id)],
      orgRoleActorIds: { owner: [], admin: [] },
    };
    const candidate: EscalationSubjectCandidate = {
      subjectKind: 'issue',
      subjectId: 'issue-1',
      anchorAt: NOW,
      owningDepartmentId: 'unit-1',
      assigneeActorId: assignee.id,
      responsibleAgentId: 'agent-1',
    };
    const steps = [
      step(
        'step-assignee',
        { afterMinutes: 1, target: { kind: 'assignee' }, action: { kind: 'notify' } },
        0,
      ),
      step(
        'step-assignee-lead',
        {
          afterMinutes: 2,
          target: { kind: 'assignee-department-lead' },
          action: { kind: 'notify' },
        },
        1,
      ),
      step(
        'step-subject-lead',
        { afterMinutes: 3, target: { kind: 'subject-lead' }, action: { kind: 'notify' } },
        2,
      ),
    ];
    const useCase = new PreviewEscalationPolicyUseCase(
      { requirePolicy: async () => policy('issue.unassigned', steps) } as never,
      targetsOf(snapshot),
      { previewCandidate: async () => candidate } as never,
    );
    const response = await useCase.execute({
      orgId: 'org-1',
      policyId: 'policy-1',
      issueId: 'issue-1',
    });
    expect(response.subject).toEqual({ kind: 'issue', id: 'issue-1' });
    expect(response.steps.map((row) => row.status)).toEqual(['resolved', 'resolved', 'resolved']);
    expect(response.steps[0]?.targets.map((row) => row.id)).toEqual([owner.id]);
    expect(response.steps[1]?.targets.map((row) => row.id)).toEqual([lead.id]);
    expect(response.steps[2]?.targets.map((row) => row.id)).toEqual([lead.id]);
  });

  test('an approval policy rejects an issueId with a 422 business-rule error', async () => {
    const useCase = new PreviewEscalationPolicyUseCase(
      {
        requirePolicy: async () =>
          policy('approval.pending', [
            step(
              'step-owner',
              {
                afterMinutes: 1,
                target: { kind: 'org-role', role: 'owner' },
                action: { kind: 'notify' },
              },
              0,
            ),
          ]),
      } as never,
      targetsOf({
        actors: [],
        departments: [],
        memberships: [],
        agents: [],
        orgRoleActorIds: { owner: [], admin: [] },
      }),
      { previewCandidate: async () => null } as never,
    );
    await expect(
      useCase.execute({ orgId: 'org-1', policyId: 'policy-1', issueId: 'issue-1' }),
    ).rejects.toMatchObject({
      errorCode: 'BUSINESS_RULE_VIOLATION',
      message: expect.stringContaining('approval.pending'),
    });
  });
});
