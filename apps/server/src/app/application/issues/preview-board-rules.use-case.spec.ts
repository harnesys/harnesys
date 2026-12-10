import { describe, expect, test } from 'bun:test';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import type { RuleDirectorySnapshot } from '../../domain/issue/rule-targets.ts';
import { PreviewBoardRulesUseCase } from './preview-board-rules.use-case.ts';

const ORG = 'org-1';
const NOW = '2026-01-01T00:00:00.000Z';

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
    statuses: [
      { key: 'todo', label: 'Todo', category: 'backlog', order: 0, isEntry: true },
      { key: 'doing', label: 'Doing', category: 'started', order: 1, isEntry: false },
      { key: 'review', label: 'Review', category: 'started', order: 2, isEntry: false },
    ],
    rules: [
      {
        id: '11111111-1111-4111-8111-111111111111',
        trigger: { type: 'status_entered', statusKey: 'doing' },
        conditions: [{ type: 'assignee_kind', value: 'none' }],
        guards: [],
        actions: [
          { type: 'assign', target: { kind: 'actor', actorId: CODER.id } },
          {
            type: 'notify',
            targets: [{ targetKind: 'org-role', role: 'owner' }],
            text: 'picked up',
          },
        ],
        position: 0,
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

function useCase(
  parts: {
    issues?: Record<string, IssueRecord>;
    dependencies?: IssueRecord[];
    activeExecution?: IssueExecution | null;
    updates?: IssueRecord[];
    boardRecord?: IssueBoardRecord;
    attempts?: number;
  } = {},
): PreviewBoardRulesUseCase {
  const rows = new Map(Object.entries(parts.issues ?? { 'issue-1': issue() }));
  const boardRecord = parts.boardRecord ?? board();
  return new PreviewBoardRulesUseCase(
    { findById: async () => boardRecord } as never,
    {
      findById: async (_orgId: string, issueId: string) => rows.get(issueId),
      update: async (_orgId: string, _issueId: string, patch: Partial<IssueRecord>) => {
        const current = rows.get('issue-1');
        if (!current) {
          throw new Error('missing issue');
        }
        const updated = { ...current, ...patch };
        rows.set('issue-1', updated);
        parts.updates?.push(updated);
        return updated;
      },
    } as never,
    { listByOrg: async () => [] } as never,
    {
      listAll: async () =>
        (parts.dependencies ?? []).map((row) => ({
          issueId: 'issue-1',
          dependsOnIssueId: row.id,
          type: 'blocks',
          createdAt: NOW,
        })),
    } as never,
    { snapshot: async () => snapshot } as never,
    {
      findById: async (_orgId: string, actorId: string) => {
        return [CODER, OWNER].find((row) => row.id === actorId) ?? null;
      },
    } as never,
    { resolveTargetActor: async () => CODER } as never,
    { findActiveByIssue: async () => parts.activeExecution ?? null } as never,
    {
      getAttemptsSnapshot: async () => ({
        status: parts.attempts ?? 0,
        assignee: 0,
        byRule: {},
      }),
    } as never,
    {} as never,
    { get: () => ({ id: 'host-1', name: 'local', listen: '127.0.0.1:0', token: 't' }) } as never,
    {} as never,
    {} as never,
    { findById: async () => null, findManagedWorkspace: async () => null } as never,
    {} as never,
    {} as never,
  );
}

describe('PreviewBoardRulesUseCase', () => {
  test('returns the resolved assignee and notification actor refs from the snapshot', async () => {
    const { preview } = await useCase().execute({
      orgId: ORG,
      boardId: 'board-1',
      issueId: 'issue-1',
    });
    expect(preview.assignee).toMatchObject({ id: CODER.id, kind: 'agent' });
    expect(preview.notifications).toEqual([
      { targets: [expect.objectContaining({ id: OWNER.id, kind: 'user' })], text: 'picked up' },
    ]);
    expect(preview.matchedRuleIds).toEqual(['11111111-1111-4111-8111-111111111111']);
    expect(preview.skippedRules).toEqual([]);
    expect(preview.targetStatusKey).toBe('doing');
    expect(preview.finalStatusKey).toBe('doing');
    expect(preview.dispatch).toBe('fire');
  });

  test('previews a move target without mutating the issue and returns none for a non-started target', async () => {
    const updates: IssueRecord[] = [];
    const { preview } = await useCase({ updates }).execute({
      orgId: ORG,
      boardId: 'board-1',
      issueId: 'issue-1',
      statusKey: 'todo',
    });
    expect(preview.targetStatusKey).toBe('todo');
    expect(preview.finalStatusKey).toBe('todo');
    expect(preview.dispatch).toBe('none');
    expect(updates).toHaveLength(0);
  });

  test('open blockers make dispatch blocked', async () => {
    const blocker = issue({ id: 'issue-blocker', statusKey: 'doing' });
    const { preview } = await useCase({
      issues: { 'issue-1': issue(), 'issue-blocker': blocker },
      dependencies: [blocker],
    }).execute({ orgId: ORG, boardId: 'board-1', issueId: 'issue-1' });
    expect(preview.dispatch).toBe('blocked');
  });

  test('an own active execution previews as a ready handoff instead of waiting', async () => {
    const execution: IssueExecution = {
      id: 'exec-1',
      orgId: ORG,
      issueId: 'issue-1',
      runId: 'run-1',
      agentId: CODER.refId,
      worktreeId: null,
      correlationId: `issue:issue-1:doing:${CODER.refId}`,
      leaseEpoch: 0,
      state: 'active',
      requestedStatus: 'doing',
      ruleId: null,
      profileId: null,
      createdAt: NOW,
      updatedAt: NOW,
    };
    const preview = useCase({ activeExecution: execution });
    const request = {
      orgId: ORG,
      boardId: 'board-1',
      issueId: 'issue-1',
      statusKey: 'review',
      assigneeActorId: CODER.id,
    };
    expect((await preview.execute(request)).preview.dispatch).toBe('waiting');
    expect(
      (await preview.execute({ ...request, actorAgentId: CODER.refId })).preview.dispatch,
    ).toBe('fire');
  });

  test('an attempts condition previews with the same snapshot the real fire reads', async () => {
    const ruleId = '99999999-9999-4999-8999-999999999999';
    const attemptsBoard = board();
    attemptsBoard.rules = [
      {
        id: ruleId,
        trigger: { type: 'status_entered', statusKey: 'review' },
        conditions: [{ type: 'attempts', scope: 'status', op: 'gte', value: 1 }],
        guards: [],
        actions: [{ type: 'assign', target: { kind: 'actor', actorId: CODER.id } }],
        position: 0,
        enabled: true,
        createdByUserId: null,
        createdByActorId: null,
        createdAt: NOW,
      },
    ];
    const request = { orgId: ORG, boardId: 'board-1', issueId: 'issue-1', statusKey: 'review' };
    const matched = await useCase({ boardRecord: attemptsBoard, attempts: 1 }).execute(request);
    expect(matched.preview.matchedRuleIds).toEqual([ruleId]);
    expect(matched.preview.dispatch).toBe('fire');

    const unmatched = await useCase({ boardRecord: attemptsBoard, attempts: 0 }).execute(request);
    expect(unmatched.preview.matchedRuleIds).toEqual([]);
    expect(unmatched.preview.dispatch).toBe('none');
  });

  test('a rule dispatch at the run cap previews as blocked, matching the real fire', async () => {
    const capped = await useCase({ attempts: 10 }).execute({
      orgId: ORG,
      boardId: 'board-1',
      issueId: 'issue-1',
    });
    expect(capped.preview.matchedRuleIds).toEqual(['11111111-1111-4111-8111-111111111111']);
    expect(capped.preview.dispatch).toBe('blocked');

    const below = await useCase({ attempts: 9 }).execute({
      orgId: ORG,
      boardId: 'board-1',
      issueId: 'issue-1',
    });
    expect(below.preview.dispatch).toBe('fire');
  });

  test('an active execution makes dispatch waiting', async () => {
    const execution: IssueExecution = {
      id: 'exec-1',
      orgId: ORG,
      issueId: 'issue-1',
      runId: 'run-1',
      agentId: CODER.refId,
      worktreeId: null,
      correlationId: 'issue:issue-1:doing:agent-1',
      leaseEpoch: 0,
      state: 'active',
      requestedStatus: 'doing',
      ruleId: null,
      profileId: null,
      createdAt: NOW,
      updatedAt: NOW,
    };
    const { preview } = await useCase({ activeExecution: execution }).execute({
      orgId: ORG,
      boardId: 'board-1',
      issueId: 'issue-1',
    });
    expect(preview.dispatch).toBe('waiting');
  });
});
