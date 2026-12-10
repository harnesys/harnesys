import { describe, expect, test } from 'bun:test';
import type { IssueEscalationWatch, IssueReason } from '@harnesys/contracts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueAttemptsSnapshot } from '../../domain/issue/issue-execution-journal.port.ts';
import type { RuleDirectorySnapshot } from '../../domain/issue/rule-targets.ts';
import { buildIssueNext } from './issue-next.ts';
import { engineRefs } from './issue-rule-support.ts';

const ORG = 'org-1';
const NOW = '2026-01-01T00:00:00.000Z';

const R1 = '11111111-1111-4111-8111-111111111111';
const R2 = '22222222-2222-4222-8222-222222222222';
const R3 = '33333333-3333-4333-8333-333333333333';
const R4 = '44444444-4444-4444-8444-444444444444';

function actor(id: string, kind: 'user' | 'agent'): ActorRecord {
  return {
    id,
    orgId: ORG,
    kind,
    refId: `${kind}-${id}`,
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

const CODER = actor('actor-coder', 'agent');
const OWNER = actor('actor-owner', 'user');

const snapshot: RuleDirectorySnapshot = {
  actors: [CODER, OWNER],
  agents: [
    {
      id: 'agent-actor-coder',
      orgId: ORG,
      name: 'Coder',
      role: 'coder',
      instructions: '',
      budgetUsdDaily: null,
      level: 'top',
      parentId: null,
      departmentId: null,
      ownerActorId: null,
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
    },
  ],
  departments: [],
  memberships: [],
  orgRoleActorIds: { owner: [OWNER.id], admin: [] },
};

function board(): IssueBoardRecord {
  return {
    id: 'board-1',
    orgId: ORG,
    name: 'Board',
    description: '',
    color: '#000000',
    icon: 'box',
    status: 'active',
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    maxRunsPerStatus: 10,
    statuses: [
      { key: 'todo', label: 'Todo', category: 'backlog', order: 0, isEntry: true },
      { key: 'doing', label: 'Doing', category: 'started', order: 1, isEntry: false },
      { key: 'review', label: 'Review', category: 'started', order: 2, isEntry: false },
      { key: 'done', label: 'Done', category: 'finished', order: 3, isEntry: false },
    ],
    rules: [
      {
        id: R1,
        name: 'retry on failure',
        trigger: { type: 'run_settled', outcomes: ['completed', 'failed'] },
        conditions: [{ type: 'assignee_kind', value: 'none' }],
        guards: [],
        actions: [
          { type: 'assign', target: { kind: 'actor', actorId: CODER.id } },
          { type: 'notify', targets: [{ targetKind: 'org-role', role: 'owner' }], text: 'settled' },
        ],
        position: 0,
        enabled: true,
        createdByUserId: null,
        createdByActorId: null,
        createdAt: NOW,
      },
      {
        id: R2,
        trigger: { type: 'run_settled', outcomes: ['cancelled'] },
        conditions: [],
        guards: [],
        actions: [
          {
            type: 'notify',
            targets: [{ targetKind: 'org-role', role: 'owner' }],
            text: 'cancelled',
          },
        ],
        position: 1,
        enabled: true,
        createdByUserId: null,
        createdByActorId: null,
        createdAt: NOW,
      },
      {
        id: R3,
        trigger: { type: 'status_entered', statusKey: 'doing' },
        conditions: [{ type: 'assignee_kind', value: 'none' }],
        guards: [],
        actions: [{ type: 'set_status', statusKey: 'review' }],
        position: 2,
        enabled: true,
        createdByUserId: null,
        createdByActorId: null,
        createdAt: NOW,
      },
      {
        id: R4,
        name: 'auto close',
        trigger: { type: 'status_entered', statusKey: 'review' },
        conditions: [],
        guards: [],
        actions: [{ type: 'set_status', statusKey: 'done' }],
        position: 3,
        enabled: true,
        createdByUserId: null,
        createdByActorId: null,
        createdAt: NOW,
      },
    ],
  };
}

function issue(parts: Partial<IssueRecord> = {}): IssueRecord {
  return {
    id: 'issue-1',
    orgId: ORG,
    boardId: 'board-1',
    title: 'Fix',
    description: '',
    statusKey: 'doing',
    priority: 2,
    type: 'task',
    assigneeAgentId: null,
    assigneeActorId: null,
    assignee: null,
    assignedByActorId: null,
    assignedBy: null,
    assignedAt: null,
    createdByActorId: null,
    createdBy: null,
    labels: [],
    parentIssueId: null,
    dueDate: null,
    closedAt: null,
    fireTrail: [],
    blockedReason: null,
    retryAt: null,
    sourceId: null,
    workspaceSubpath: null,
    branch: null,
    worktreeOnStatus: null,
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...parts,
  };
}

const attempts: IssueAttemptsSnapshot = { status: 3, assignee: 1, byRule: {} };

async function nextFor(parts: { issue?: IssueRecord; boardRecord?: IssueBoardRecord | null }) {
  const boardRecord = parts.boardRecord === undefined ? board() : parts.boardRecord;
  const issueRecord = parts.issue ?? issue();
  const refs =
    boardRecord === null
      ? null
      : await engineRefs({
          board: boardRecord,
          labels: { findById: async () => undefined } as never,
          snapshot,
          orgId: ORG,
        });
  return buildIssueNext({
    issue: issueRecord,
    board: boardRecord,
    refs,
    openBlockers: false,
    attempts,
    reason: null,
    escalation: null,
  });
}

describe('buildIssueNext', () => {
  test('onSettle lists matching run_settled rules with their outcomes and assign target', async () => {
    const next = await nextFor({ issue: issue({ statusKey: 'todo' }) });
    expect(next.onSettle).toEqual([
      {
        ruleId: R1,
        name: 'retry on failure',
        outcomes: ['completed', 'failed'],
        assignee: expect.objectContaining({ id: CODER.id, kind: 'agent' }),
      },
      { ruleId: R2, outcomes: ['cancelled'], assignee: null },
    ]);
  });

  test('onSettle drops rules whose conditions do not match the issue', async () => {
    const assigned = issue({
      statusKey: 'todo',
      assigneeActorId: CODER.id,
      assignee: {
        id: CODER.id,
        kind: 'agent',
        displayName: CODER.displayName,
        handle: null,
        avatar: null,
        color: null,
        status: 'active',
      },
    });
    const next = await nextFor({ issue: assigned });
    expect(next.onSettle).toEqual([{ ruleId: R2, outcomes: ['cancelled'], assignee: null }]);
  });

  test('onStatusEntry evaluates the current status entry with the real cascade engine', async () => {
    const next = await nextFor({});
    expect(next.onStatusEntry).toEqual([{ ruleId: R3 }, { ruleId: R4, name: 'auto close' }]);
    expect(next.onStatusEntryStatusKey).toBe('doing');
  });

  test('a chosen statusKey projects the entry into that status', async () => {
    const facts = {
      issue: issue({ statusKey: 'todo' }),
      board: board(),
      refs: await engineRefs({
        board: board(),
        labels: { findById: async () => undefined } as never,
        snapshot,
        orgId: ORG,
      }),
      openBlockers: false,
      attempts,
      reason: null,
      escalation: null,
    };
    const chosen = buildIssueNext({ ...facts, statusEntryStatusKey: 'review' });
    expect(chosen.onStatusEntryStatusKey).toBe('review');
    expect(chosen.onStatusEntry).toEqual([{ ruleId: R4, name: 'auto close' }]);
    const idle = buildIssueNext({ ...facts, statusEntryStatusKey: 'todo' });
    expect(idle.onStatusEntryStatusKey).toBe('todo');
    expect(idle.onStatusEntry).toEqual([]);
  });

  test('cap reports the effective limit, attempts and reached flag', async () => {
    const capped = board();
    capped.statuses = capped.statuses.map((status) =>
      status.key === 'doing' ? { ...status, maxRunsPerStatus: 3 } : status,
    );
    const next = await nextFor({ boardRecord: capped });
    expect(next.cap).toEqual({ maxRunsPerStatus: 3, attempts: 3, reached: true });
    const uncapped = await nextFor({});
    expect(uncapped.cap).toEqual({ maxRunsPerStatus: 10, attempts: 3, reached: false });
  });

  test('watchdog maps the escalation watch onto the projection', async () => {
    const watch: IssueEscalationWatch = {
      policyId: 'policy-1',
      policyName: 'blocked SLA',
      scope: 'board',
      departmentId: null,
      boardId: 'board-1',
      statuses: ['doing'],
      inStatusSince: NOW,
      nextStepPosition: 0,
      nextAfterMinutes: 240,
      nextStepAt: '2026-01-01T04:00:00.000Z',
      nextActionKind: 'assign',
    };
    const next = await nextFor({});
    const withWatch = buildIssueNext({
      issue: issue(),
      board: board(),
      refs: await engineRefs({
        board: board(),
        labels: { findById: async () => undefined } as never,
        snapshot,
        orgId: ORG,
      }),
      openBlockers: false,
      attempts,
      reason: { code: 'no-rule-matched' },
      escalation: watch,
    });
    expect(next.watchdog).toBeUndefined();
    expect(withWatch.watchdog).toEqual({
      policyId: 'policy-1',
      nextActionKind: 'assign',
      nextStepAt: '2026-01-01T04:00:00.000Z',
    });
    expect(withWatch.reason).toEqual({ code: 'no-rule-matched' });
  });

  test('without a board only the non-engine parts survive', async () => {
    const reason: IssueReason = { code: 'done' };
    const next = buildIssueNext({
      issue: issue(),
      board: null,
      refs: null,
      openBlockers: false,
      attempts,
      reason,
      escalation: null,
    });
    expect(next).toEqual({ reason });
  });
});
