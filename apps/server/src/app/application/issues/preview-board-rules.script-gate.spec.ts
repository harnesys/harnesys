import { describe, expect, test } from 'bun:test';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { PreviewBoardRulesUseCase } from './preview-board-rules.use-case.ts';

const ORG = 'org-1';
const NOW = '2026-01-01T00:00:00.000Z';
const RULE_ID = '55555555-5555-4555-8555-555555555555';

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
    rules: [],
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

function useCase(scripts: unknown): PreviewBoardRulesUseCase {
  return new PreviewBoardRulesUseCase(
    { findById: async () => board() } as never,
    { findById: async () => issue(), update: async () => issue() } as never,
    { listByOrg: async () => [] } as never,
    { listAll: async () => [] } as never,
    {
      snapshot: async () => ({
        actors: [],
        agents: [],
        departments: [],
        memberships: [],
        orgRoleActorIds: { owner: [], admin: [] },
      }),
    } as never,
    { findById: async () => null } as never,
    { resolveTargetActor: async () => null } as never,
    { findActiveByIssue: async () => null } as never,
    { getAttemptsSnapshot: async () => ({ status: 0, assignee: 0, byRule: {} }) } as never,
    {} as never,
    { get: () => ({ id: 'host-1', name: 'local', listen: '127.0.0.1:0', token: 't' }) } as never,
    {} as never,
    { findById: async () => null, findDefaultSource: async () => null } as never,
    {} as never,
    {} as never,
    scripts as never,
  );
}

describe('PreviewBoardRulesUseCase script gates', () => {
  test('a gate script payload previews as waiting even without an assignee', async () => {
    const { preview } = await useCase(undefined).execute({
      orgId: ORG,
      boardId: 'board-1',
      issueId: 'issue-1',
      rule: {
        name: 'lint gate',
        trigger: { type: 'status_entered', statusKey: 'review' },
        conditions: [],
        guards: [],
        actions: [
          {
            type: 'run_script',
            step: 'lint',
            script: { command: 'true', shell: 'bash', timeoutS: 5 },
            verdicts: ['ok'],
            phase: 'gate',
            comment: 'always',
          },
        ],
        position: 0,
        enabled: true,
      },
      ruleId: RULE_ID,
    });
    expect(preview.matchedRuleIds).toEqual([RULE_ID]);
    expect(preview.dispatch).toBe('waiting');
  });

  test('an active script gate wins over the previewed gate payload', async () => {
    const { preview } = await useCase({
      gateBlockReason: async () => 'script gate validate is still running',
    }).execute({
      orgId: ORG,
      boardId: 'board-1',
      issueId: 'issue-1',
      rule: {
        name: 'lint gate',
        trigger: { type: 'status_entered', statusKey: 'doing' },
        conditions: [],
        guards: [],
        actions: [
          {
            type: 'run_script',
            step: 'lint',
            script: { command: 'true', shell: 'bash', timeoutS: 5 },
            verdicts: ['ok'],
            phase: 'gate',
            comment: 'always',
          },
        ],
        position: 0,
        enabled: true,
      },
    });
    expect(preview.dispatch).toBe('blocked');
  });

  test('an unsaved rule preview uses a stable preview rule id', async () => {
    const rule = {
      name: 'lint gate',
      trigger: { type: 'status_entered' as const, statusKey: 'review' },
      conditions: [],
      guards: [],
      actions: [
        {
          type: 'run_script' as const,
          step: 'lint',
          script: { command: 'true', shell: 'bash' as const, timeoutS: 5 },
          verdicts: ['ok'],
          phase: 'gate' as const,
          comment: 'always' as const,
        },
      ],
      position: 0,
      enabled: true,
    };
    const first = await useCase(undefined).execute({
      orgId: ORG,
      boardId: 'board-1',
      issueId: 'issue-1',
      rule,
    });
    const second = await useCase(undefined).execute({
      orgId: ORG,
      boardId: 'board-1',
      issueId: 'issue-1',
      rule,
    });
    expect(first.preview.matchedRuleIds).toEqual(['00000000-0000-4000-8000-000000000000']);
    expect(second.preview.matchedRuleIds).toEqual(first.preview.matchedRuleIds);
    expect(second.preview.scripts).toEqual(first.preview.scripts);
  });

  test('an active script gate makes dispatch blocked even without an assignee', async () => {
    const { preview } = await useCase({
      gateBlockReason: async () => 'script gate validate is still running',
    }).execute({ orgId: ORG, boardId: 'board-1', issueId: 'issue-1' });
    expect(preview.matchedRuleIds).toEqual([]);
    expect(preview.dispatch).toBe('blocked');
  });
});
