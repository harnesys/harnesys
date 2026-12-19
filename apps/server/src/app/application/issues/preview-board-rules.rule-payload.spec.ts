import { describe, expect, test } from 'bun:test';
import type { BoardRuleInput } from '@harnesys/contracts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import type { BoardRuleRecord, IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { RuleDirectorySnapshot } from '../../domain/issue/rule-targets.ts';
import { PreviewBoardRulesUseCase } from './preview-board-rules.use-case.ts';

const ORG = 'org-1';
const NOW = '2026-01-01T00:00:00.000Z';
const RULE_ID = '55555555-5555-4555-8555-555555555555';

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

function board(rules: BoardRuleRecord[] = []): IssueBoardRecord {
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
    rules,
  };
}

function issue(): IssueRecord {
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

function useCase(boardRecord: IssueBoardRecord, updates: IssueRecord[] = []) {
  return new PreviewBoardRulesUseCase(
    { findById: async () => boardRecord } as never,
    {
      findById: async (_orgId: string, issueId: string) => (issueId === 'issue-1' ? issue() : null),
      update: async (_orgId: string, _issueId: string, patch: Partial<IssueRecord>) => {
        const updated = { ...issue(), ...patch };
        updates.push(updated);
        return updated;
      },
    } as never,
    { listByOrg: async () => [] } as never,
    { listAll: async () => [] } as never,
    { snapshot: async () => snapshot } as never,
    {
      findById: async (_orgId: string, actorId: string) =>
        [CODER, OWNER].find((row) => row.id === actorId) ?? null,
    } as never,
    { resolveTargetActor: async () => CODER } as never,
    { findActiveByIssue: async () => null } as never,
    { getAttemptsSnapshot: async () => ({ status: 0, assignee: 0, byRule: {} }) } as never,
    {} as never,
    { get: () => ({ id: 'host-1', name: 'local', listen: '127.0.0.1:0', token: 't' }) } as never,
    {} as never,
    { findById: async () => null, findDefaultSource: async () => null } as never,
    {} as never,
    {} as never,
  );
}

describe('PreviewBoardRulesUseCase rule payload preview', () => {
  const hypotheticalRule: BoardRuleInput = {
    name: 'review pickup',
    trigger: { type: 'status_entered', statusKey: 'review' },
    conditions: [],
    guards: [],
    actions: [
      { type: 'assign', target: { kind: 'actor', actorId: CODER.id } },
      { type: 'notify', targets: [{ targetKind: 'org-role', role: 'owner' }], text: 'reviewing' },
    ],
    position: 0,
    enabled: true,
  };

  test('previews an unsaved rule against the card without writing', async () => {
    const updates: IssueRecord[] = [];
    const { preview } = await useCase(board(), updates).execute({
      orgId: ORG,
      boardId: 'board-1',
      issueId: 'issue-1',
      rule: hypotheticalRule,
      ruleId: RULE_ID,
    });
    expect(preview.matchedRuleIds).toEqual([RULE_ID]);
    expect(preview.assignee).toMatchObject({ id: CODER.id, kind: 'agent' });
    expect(preview.notifications).toEqual([
      { targets: [expect.objectContaining({ id: OWNER.id, kind: 'user' })], text: 'reviewing' },
    ]);
    expect(preview.finalStatusKey).toBe('review');
    expect(updates).toHaveLength(0);
  });

  test('preview of the rule payload equals the fire projection of the saved rule', async () => {
    const savedBoard = board([
      {
        ...hypotheticalRule,
        id: RULE_ID,
        createdByUserId: null,
        createdByActorId: null,
        createdAt: NOW,
      },
    ]);
    const previewed = await useCase(board()).execute({
      orgId: ORG,
      boardId: 'board-1',
      issueId: 'issue-1',
      rule: hypotheticalRule,
      ruleId: RULE_ID,
    });
    const fired = await useCase(savedBoard).execute({
      orgId: ORG,
      boardId: 'board-1',
      issueId: 'issue-1',
      statusKey: 'review',
    });
    expect(previewed.preview).toEqual(fired.preview);
  });

  test('a run_settled rule payload previews against its outcomes instead of a status entry', async () => {
    const { preview } = await useCase(board()).execute({
      orgId: ORG,
      boardId: 'board-1',
      issueId: 'issue-1',
      rule: {
        name: 'retry failed',
        trigger: { type: 'run_settled', outcomes: ['failed', 'cancelled'] },
        conditions: [],
        guards: [],
        actions: [{ type: 'assign', target: { kind: 'actor', actorId: CODER.id } }],
        position: 0,
        enabled: true,
      },
      ruleId: RULE_ID,
    });
    expect(preview.matchedRuleIds).toEqual([RULE_ID]);
    expect(preview.assignee).toMatchObject({ id: CODER.id, kind: 'agent' });
    expect(preview.targetStatusKey).toBe('doing');
  });

  test('a verdict edge previews with its verdict', async () => {
    const { preview } = await useCase(board()).execute({
      orgId: ORG,
      boardId: 'board-1',
      issueId: 'issue-1',
      rule: {
        name: 'approve',
        trigger: { type: 'run_settled', outcomes: ['completed'], verdicts: ['approved'] },
        conditions: [],
        guards: [],
        actions: [{ type: 'assign', target: { kind: 'actor', actorId: CODER.id } }],
        position: 0,
        enabled: true,
      },
      ruleId: RULE_ID,
    });
    expect(preview.matchedRuleIds).toEqual([RULE_ID]);
    expect(preview.assignee).toMatchObject({ id: CODER.id, kind: 'agent' });
  });

  test('a run_script action previews its script plan', async () => {
    const { preview } = await useCase(board()).execute({
      orgId: ORG,
      boardId: 'board-1',
      issueId: 'issue-1',
      rule: {
        name: 'lint',
        trigger: { type: 'status_entered', statusKey: 'review' },
        conditions: [],
        guards: [],
        actions: [
          {
            type: 'run_script',
            step: 'lint',
            script: { command: 'bun test', shell: 'bash', timeoutS: 30 },
            verdicts: ['approved'],
            phase: 'effect',
            comment: 'on_failure',
          },
        ],
        position: 0,
        enabled: true,
      },
      ruleId: RULE_ID,
    });
    expect(preview.matchedRuleIds).toEqual([RULE_ID]);
    expect(preview.scripts).toEqual([
      {
        ruleId: RULE_ID,
        step: 'lint',
        command: 'bun test',
        verdicts: ['approved'],
        phase: 'effect',
      },
    ]);
  });

  test('a script_settled rule payload previews with its step and verdicts', async () => {
    const { preview } = await useCase(board()).execute({
      orgId: ORG,
      boardId: 'board-1',
      issueId: 'issue-1',
      rule: {
        name: 'after lint',
        trigger: {
          type: 'script_settled',
          step: 'lint',
          outcomes: ['completed'],
          verdicts: ['approved'],
        },
        conditions: [],
        guards: [],
        actions: [{ type: 'assign', target: { kind: 'actor', actorId: CODER.id } }],
        position: 0,
        enabled: true,
      },
      ruleId: RULE_ID,
    });
    expect(preview.matchedRuleIds).toEqual([RULE_ID]);
    expect(preview.assignee).toMatchObject({ id: CODER.id, kind: 'agent' });
    expect(preview.scripts).toEqual([]);
  });

  test('a pinned run_settled rule previews only for its source column', async () => {
    const pinned: BoardRuleInput = {
      name: 'retry in review',
      trigger: { type: 'run_settled', outcomes: ['failed'], statusKey: 'review' },
      conditions: [],
      guards: [],
      actions: [{ type: 'assign', target: { kind: 'actor', actorId: CODER.id } }],
      position: 0,
      enabled: true,
    };
    const inColumn = await useCase(board()).execute({
      orgId: ORG,
      boardId: 'board-1',
      issueId: 'issue-1',
      statusKey: 'review',
      rule: pinned,
      ruleId: RULE_ID,
    });
    expect(inColumn.preview.matchedRuleIds).toEqual([RULE_ID]);

    const elsewhere = await useCase(board()).execute({
      orgId: ORG,
      boardId: 'board-1',
      issueId: 'issue-1',
      statusKey: 'doing',
      rule: pinned,
      ruleId: RULE_ID,
    });
    expect(elsewhere.preview.matchedRuleIds).toEqual([]);
  });
});
