import type { ActorRecord } from '../../domain/actor/actor.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueAttemptsSnapshot } from '../../domain/issue/issue-execution-journal.port.ts';
import type { RuleDirectorySnapshot } from '../../domain/issue/rule-targets.ts';
import { buildIssueNext } from './issue-next.ts';
import { engineRefs } from './issue-rule-support.ts';

export const ORG = 'org-1';
export const NOW = '2026-01-01T00:00:00.000Z';

export const R1 = '11111111-1111-4111-8111-111111111111';
export const R2 = '22222222-2222-4222-8222-222222222222';
export const R3 = '33333333-3333-4333-8333-333333333333';
export const R4 = '44444444-4444-4444-8444-444444444444';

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

export const CODER = actor('actor-coder', 'agent');
const OWNER = actor('actor-owner', 'user');

export const snapshot: RuleDirectorySnapshot = {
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

export function board(): IssueBoardRecord {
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
          { type: 'set_status', statusKey: 'done' },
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

export function issue(parts: Partial<IssueRecord> = {}): IssueRecord {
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
    startDate: null,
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

export const attempts: IssueAttemptsSnapshot = { status: 3, assignee: 1, byRule: {} };

export async function nextFor(parts: {
  issue?: IssueRecord;
  boardRecord?: IssueBoardRecord | null;
}) {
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
