import { describe, expect, test } from 'bun:test';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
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
    statuses: [{ key: 'doing', label: 'Doing', category: 'started', order: 0, isEntry: true }],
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

describe('PreviewBoardRulesUseCase', () => {
  test('returns the resolved assignee and notification actor refs from the snapshot', async () => {
    const snapshot: RuleDirectorySnapshot = {
      actors: [CODER, OWNER],
      agents: [
        {
          id: 'agent-actor-coder',
          orgId: ORG,
          name: 'Coder',
          role: 'coder',
          instructions: '',
          modelId: 'model',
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
    const useCase = new PreviewBoardRulesUseCase(
      { findById: async () => board() } as never,
      { findById: async () => issue() } as never,
      { findById: async () => undefined } as never,
      { listAll: async () => [] } as never,
      { snapshot: async () => snapshot } as never,
    );
    const { preview } = await useCase.execute({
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
  });
});
