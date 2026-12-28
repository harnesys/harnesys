import { describe, expect, test } from 'bun:test';
import type { DepartmentRecord } from '../../domain/department/department.ts';
import type {
  EscalationClaimInput,
  EscalationSubjectQuery,
} from '../../domain/escalation/escalation.port.ts';
import type {
  EscalationPolicyRecord,
  EscalationSubjectCandidate,
} from '../../domain/escalation/escalation.ts';
import { ESCALATION_STALE_CLAIM_MS } from '../../domain/escalation/escalation-policy.ts';
import { RecordingLogger } from '../../infra/persistence/sqlite/persistence-session.fixture.ts';
import { FireEscalationsUseCase } from './fire-escalations.use-case.ts';

const NOW = '2026-12-03T12:00:00.000Z';
const ANCHOR = '2026-12-03T09:00:00.000Z';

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

function statusAgedPolicy(input: {
  id: string;
  statusKeys: string[];
  departmentId?: string | null;
  boardId?: string | null;
}): EscalationPolicyRecord {
  return {
    id: input.id,
    orgId: 'org-1',
    departmentId: input.departmentId ?? null,
    boardId: input.boardId ?? null,
    name: input.id,
    event: 'issue.status_aged',
    statusKeys: input.statusKeys,
    enabled: true,
    effectiveFrom: '2026-12-01T00:00:00.000Z',
    createdAt: NOW,
    updatedAt: NOW,
    steps: [
      {
        id: `${input.id}-step`,
        orgId: 'org-1',
        policyId: input.id,
        position: 0,
        afterMinutes: 60,
        target: { kind: 'org-role', role: 'owner' },
        action: { kind: 'notify' },
      },
    ],
  };
}

function candidate(statusKey: string): EscalationSubjectCandidate {
  return {
    subjectKind: 'issue',
    subjectId: 'issue-1',
    anchorAt: ANCHOR,
    owningDepartmentId: 'unit-1',
    assigneeActorId: null,
    responsibleAgentId: null,
    boardId: 'board-1',
    statusKey,
  };
}

function sweep(input: {
  policies: EscalationPolicyRecord[];
  departments: DepartmentRecord[];
  subjects: EscalationSubjectCandidate[];
}): {
  useCase: FireEscalationsUseCase;
  claims: EscalationClaimInput[];
  queries: EscalationSubjectQuery[];
} {
  const claims: EscalationClaimInput[] = [];
  const queries: EscalationSubjectQuery[] = [];
  const useCase = new FireEscalationsUseCase(
    {
      listWithDefaults: async () => input.policies,
      departmentsOf: async () => input.departments,
    } as never,
    {
      claim: async (claim: EscalationClaimInput) => {
        claims.push(claim);
        return {
          outcome: 'claimed',
          event: {
            id: `event-${claim.policy.id}`,
            orgId: claim.orgId,
            policyId: claim.policy.id,
            policyName: claim.policy.name,
            stepId: claim.step.id,
            stepPosition: claim.step.position,
            subjectKind: claim.subjectKind,
            subjectId: claim.subjectId,
            anchorAt: claim.anchorAt,
            state: 'claimed',
            attempts: 1,
            actionKind: claim.step.action.kind,
            targetActorId: null,
            detail: null,
            lastError: null,
            claimedAt: claim.now,
            finishedAt: null,
          },
        };
      },
      finish: async () => ({ id: 'finished' }),
    } as never,
    {
      forEvent: () => ({
        listDue: async (query: EscalationSubjectQuery) => {
          queries.push(query);
          return input.subjects.filter((subject) =>
            query.boardId === null || query.boardId === undefined
              ? true
              : subject.boardId === query.boardId,
          );
        },
      }),
    } as never,
    {
      snapshot: async () => ({
        actors: [],
        departments: [],
        memberships: [],
        agents: [],
        orgRoleActorIds: { owner: [], admin: [] },
      }),
    } as never,
    {
      execute: async () => ({
        state: 'done',
        targetActorId: null,
        detail: 'notified',
        lastError: null,
      }),
    } as never,
    new RecordingLogger(),
  );
  return { useCase, claims, queries };
}

describe('FireEscalationsUseCase status_aged winner', () => {
  test('a covering unit policy fires when the board policy does not watch the status', async () => {
    const boardPolicy = statusAgedPolicy({
      id: 'policy-board',
      statusKeys: ['review'],
      boardId: 'board-1',
    });
    const unitPolicy = statusAgedPolicy({
      id: 'policy-unit',
      statusKeys: ['blocked'],
      departmentId: 'unit-1',
    });
    const { useCase, claims } = sweep({
      policies: [boardPolicy, unitPolicy],
      departments: [unit('unit-1', null)],
      subjects: [candidate('blocked')],
    });

    const summary = await useCase.execute({ orgId: 'org-1', now: NOW });

    expect(claims.map((claim) => claim.policy.id)).toEqual(['policy-unit']);
    expect(summary.claimed).toBe(1);
    expect(summary.done).toBe(1);
  });

  test('no policy claims when no enabled policy watches the subject status', async () => {
    const boardPolicy = statusAgedPolicy({
      id: 'policy-board',
      statusKeys: ['review'],
      boardId: 'board-1',
    });
    const orgPolicy = statusAgedPolicy({ id: 'policy-org', statusKeys: ['waiting'] });
    const { useCase, claims } = sweep({
      policies: [boardPolicy, orgPolicy],
      departments: [],
      subjects: [candidate('blocked')],
    });

    const summary = await useCase.execute({ orgId: 'org-1', now: NOW });

    expect(claims).toEqual([]);
    expect(summary.claimed).toBe(0);
  });

  test('passes step and staleBefore window to subject providers', async () => {
    const policy = statusAgedPolicy({ id: 'policy-stale', statusKeys: ['blocked'] });
    const { useCase, queries } = sweep({
      policies: [policy],
      departments: [],
      subjects: [],
    });

    await useCase.execute({ orgId: 'org-1', now: NOW });

    expect(queries).toHaveLength(1);
    expect(queries[0]?.step.id).toBe('policy-stale-step');
    expect(queries[0]?.staleBefore).toBe(
      new Date(Date.parse(NOW) - ESCALATION_STALE_CLAIM_MS).toISOString(),
    );
  });
});
