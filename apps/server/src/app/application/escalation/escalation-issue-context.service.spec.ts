import { describe, expect, test } from 'bun:test';
import type { EscalationEventKind } from '@harnesys/contracts';
import type { DepartmentRecord } from '../../domain/department/department.ts';
import { DepartmentMembershipPort } from '../../domain/department/department-membership.port.ts';
import type { EscalationSubjectProviderPort } from '../../domain/escalation/escalation.port.ts';
import type {
  EscalationPolicyRecord,
  EscalationSubjectCandidate,
} from '../../domain/escalation/escalation.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { EscalationIssueContextService } from './escalation-issue-context.service.ts';

const NOW = '2026-12-03T12:00:00.000Z';
const ENTERED = '2026-12-03T09:00:00.000Z';

function department(id: string, parentId: string | null): DepartmentRecord {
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

function statusAgedPolicy(input: {
  id: string;
  name: string;
  statusKeys: string[];
  departmentId?: string | null;
  boardId?: string | null;
}): EscalationPolicyRecord {
  return {
    id: input.id,
    orgId: 'org-1',
    departmentId: input.departmentId ?? null,
    boardId: input.boardId ?? undefined,
    name: input.name,
    event: 'issue.status_aged',
    statusKeys: input.statusKeys,
    enabled: true,
    effectiveFrom: '2026-12-01T00:00:00.000Z',
    createdAt: NOW,
    updatedAt: NOW,
    steps: [],
  };
}

function issue(patch: Record<string, unknown> = {}): IssueRecord {
  return {
    id: 'issue-1',
    orgId: 'org-1',
    boardId: 'board-1',
    statusKey: 'blocked',
    assigneeActorId: null,
    dueDate: null,
    closedAt: null,
    archivedAt: null,
    statusEnteredAt: ENTERED,
    ...patch,
  } as IssueRecord;
}

function board(patch: Partial<IssueBoardRecord> = {}): IssueBoardRecord {
  return {
    id: 'board-1',
    orgId: 'org-1',
    name: 'Board',
    description: '',
    color: '',
    icon: '',
    status: 'active',
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    statuses: [
      { key: 'todo', label: 'Todo', category: 'backlog', order: 0, isEntry: true },
      { key: 'doing', label: 'Doing', category: 'started', order: 1, isEntry: false },
      { key: 'blocked', label: 'Blocked', category: 'backlog', order: 2, isEntry: false },
    ],
    rules: [],
    ...patch,
  };
}

function candidateFor(anchorAt: string | null): EscalationSubjectCandidate {
  return {
    subjectKind: 'issue',
    subjectId: 'issue-1',
    anchorAt: anchorAt ?? NOW,
    owningDepartmentId: null,
    assigneeActorId: null,
    responsibleAgentId: null,
    boardId: 'board-1',
  };
}

interface SubjectsStub {
  candidates: Partial<Record<EscalationEventKind, EscalationSubjectCandidate | null>>;
}

function subjectsStub(stub: SubjectsStub) {
  return {
    forEvent(event: EscalationEventKind): EscalationSubjectProviderPort {
      return {
        event,
        listDue: async () => [],
        findSubject: async () => stub.candidates[event] ?? null,
      } as EscalationSubjectProviderPort;
    },
  } as never;
}

function issuesStub(record: IssueRecord) {
  return { findById: async () => record } as never;
}

function boardsStub(record: IssueBoardRecord) {
  return { findById: async () => record } as never;
}

function service(
  stub: SubjectsStub,
  memberships: DepartmentMembershipPort = { listByActor: async () => [] } as never,
) {
  return new EscalationIssueContextService(
    subjectsStub(stub),
    issuesStub(issue()),
    boardsStub(board()),
    {} as never,
    memberships,
  );
}

describe('EscalationIssueContextService resolve with status_aged', () => {
  test('a board policy wins over the org policy and anchors at statusEnteredAt', async () => {
    const boardPolicy = statusAgedPolicy({
      id: 'policy-board',
      name: 'Board watchdog',
      statusKeys: ['blocked'],
      boardId: 'board-1',
    });
    const orgPolicy = statusAgedPolicy({
      id: 'policy-org',
      name: 'Org watchdog',
      statusKeys: ['blocked'],
    });
    const resolved = await service({
      candidates: { 'issue.status_aged': candidateFor(ENTERED) },
    }).resolve({
      orgId: 'org-1',
      issueId: 'issue-1',
      policies: [orgPolicy, boardPolicy],
      departments: [],
    });
    expect(resolved.context?.event).toBe('issue.status_aged');
    expect(resolved.context?.policy?.id).toBe('policy-board');
    expect(resolved.context?.candidate.anchorAt).toBe(ENTERED);
  });

  test('without a board policy the org policy applies', async () => {
    const orgPolicy = statusAgedPolicy({
      id: 'policy-org',
      name: 'Org watchdog',
      statusKeys: ['blocked'],
    });
    const resolved = await service({
      candidates: { 'issue.status_aged': candidateFor(ENTERED) },
    }).resolve({
      orgId: 'org-1',
      issueId: 'issue-1',
      policies: [orgPolicy],
      departments: [],
    });
    expect(resolved.context?.policy?.id).toBe('policy-org');
  });

  test('the unit policy of the owning board unit beats the org policy', async () => {
    const unitPolicy = statusAgedPolicy({
      id: 'policy-unit',
      name: 'Unit watchdog',
      statusKeys: ['blocked'],
      departmentId: 'unit-1',
    });
    const orgPolicy = statusAgedPolicy({
      id: 'policy-org',
      name: 'Org watchdog',
      statusKeys: ['blocked'],
    });
    const memberships = {
      listByActor: async () => [],
    } as never;
    const resolved = await new EscalationIssueContextService(
      subjectsStub({ candidates: { 'issue.status_aged': candidateFor(ENTERED) } }),
      issuesStub(issue()),
      boardsStub(board({ departmentId: 'unit-1' })),
      {} as never,
      memberships,
    ).resolve({
      orgId: 'org-1',
      issueId: 'issue-1',
      policies: [orgPolicy, unitPolicy],
      departments: [department('unit-1', null)],
    });
    expect(resolved.context?.policy?.id).toBe('policy-unit');
  });

  test('a lower-scope policy that watches the status applies when the board policy does not', async () => {
    const boardPolicy = statusAgedPolicy({
      id: 'policy-board',
      name: 'Board watchdog',
      statusKeys: ['review'],
      boardId: 'board-1',
    });
    const orgPolicy = statusAgedPolicy({
      id: 'policy-org',
      name: 'Org watchdog',
      statusKeys: ['blocked'],
    });
    const resolved = await service({
      candidates: { 'issue.status_aged': candidateFor(ENTERED) },
    }).resolve({
      orgId: 'org-1',
      issueId: 'issue-1',
      policies: [orgPolicy, boardPolicy],
      departments: [],
    });
    expect(resolved.context?.policy?.id).toBe('policy-org');
  });

  test('an explicitly requested status_aged event reports that no policy watches the status', async () => {
    const boardPolicy = statusAgedPolicy({
      id: 'policy-board',
      name: 'Board watchdog',
      statusKeys: ['review'],
      boardId: 'board-1',
    });
    const resolved = await service({
      candidates: { 'issue.status_aged': candidateFor(ENTERED) },
    }).resolve({
      orgId: 'org-1',
      issueId: 'issue-1',
      policies: [boardPolicy],
      departments: [],
      requestedEvent: 'issue.status_aged',
    });
    expect(resolved.context?.policy).toBeNull();
    expect(resolved.context?.reason).toBe(
      'No issue.status_aged escalation policy covers this issue',
    );
  });

  test('a completed-but-not-transitioned open card in a watched status is still a status_aged subject', async () => {
    const boardPolicy = statusAgedPolicy({
      id: 'policy-board',
      name: 'Board watchdog',
      statusKeys: ['doing'],
      boardId: 'board-1',
    });
    const resolved = await new EscalationIssueContextService(
      subjectsStub({
        candidates: {
          'issue.stalled': null,
          'issue.status_aged': candidateFor(ENTERED),
        },
      }),
      issuesStub(issue({ statusKey: 'doing', assigneeActorId: 'actor-1' })),
      boardsStub(board()),
      { findActiveByIssue: async () => null } as never,
      { listByActor: async () => [] } as never,
    ).resolve({
      orgId: 'org-1',
      issueId: 'issue-1',
      policies: [boardPolicy],
      departments: [],
    });
    expect(resolved.context?.event).toBe('issue.status_aged');
    expect(resolved.context?.policy?.id).toBe('policy-board');
  });

  test('a card without statusEnteredAt does not age', async () => {
    const boardPolicy = statusAgedPolicy({
      id: 'policy-board',
      name: 'Board watchdog',
      statusKeys: ['blocked'],
      boardId: 'board-1',
    });
    const resolved = await new EscalationIssueContextService(
      subjectsStub({ candidates: { 'issue.status_aged': candidateFor(ENTERED) } }),
      issuesStub(issue({ statusEnteredAt: null })),
      boardsStub(board()),
      {} as never,
      { listByActor: async () => [] } as never,
    ).resolve({
      orgId: 'org-1',
      issueId: 'issue-1',
      policies: [boardPolicy],
      departments: [],
    });
    expect(resolved.context).toBeNull();
  });
});

describe('EscalationIssueContextService previewCandidate', () => {
  test('loads the issue assignee and falls back to the primary unit when the board has none', async () => {
    const serviceInstance = new EscalationIssueContextService(
      { forEvent: () => ({}) } as never,
      {
        findById: async () => ({
          id: 'issue-1',
          boardId: 'board-1',
          assigneeActorId: 'actor-1',
        }),
      } as never,
      { findById: async () => ({ id: 'board-1', departmentId: null }) } as never,
      {} as never,
      {
        listByActor: async () => [
          { departmentId: 'unit-other', isPrimary: false },
          { departmentId: 'unit-1', isPrimary: true },
        ],
      } as never,
    );
    const candidate = await serviceInstance.previewCandidate({
      orgId: 'org-1',
      issueId: 'issue-1',
    });
    expect(candidate).toMatchObject({
      subjectKind: 'issue',
      subjectId: 'issue-1',
      assigneeActorId: 'actor-1',
      owningDepartmentId: 'unit-1',
    });
  });
});
