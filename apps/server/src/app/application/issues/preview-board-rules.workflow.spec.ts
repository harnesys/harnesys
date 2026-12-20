import { describe, expect, test } from 'bun:test';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { PublishedWorkflowVersion } from '../../domain/issue/workflow-board.port.ts';
import { WorkflowDefinitionLookupPort } from '../../domain/issue/workflow-board.port.ts';
import { PreviewBoardRulesUseCase } from './preview-board-rules.use-case.ts';

const ORG = 'org-1';
const NOW = '2026-12-03T00:00:00.000Z';
const WORKFLOW_ID = '99999999-9999-4999-8999-999999999999';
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
      { key: 'review', label: 'Review', category: 'started', order: 1, isEntry: false },
      { key: 'done', label: 'Done', category: 'finished', order: 2, isEntry: false },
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
    statusKey: 'review',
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

class FakeLookup extends WorkflowDefinitionLookupPort {
  async resolvePublished(): Promise<PublishedWorkflowVersion | undefined> {
    return {
      workflowId: WORKFLOW_ID,
      versionId: '88888888-8888-4888-8888-888888888888',
      versionNumber: 2,
      slug: 'audit',
      name: 'Audit',
      tags: [],
      spec: {} as never,
      capabilities: {} as never,
      contentHash: 'hash',
      publishedAt: NOW,
    };
  }
}

function useCase(workflows: unknown, lookup = new FakeLookup()): PreviewBoardRulesUseCase {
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
    undefined,
    workflows as never,
    lookup,
  );
}

describe('PreviewBoardRulesUseCase workflows', () => {
  test('a gate workflow payload previews as waiting and reports its workflow metadata', async () => {
    const { preview } = await useCase(undefined).execute({
      orgId: ORG,
      boardId: 'board-1',
      issueId: 'issue-1',
      rule: {
        trigger: { type: 'status_entered', statusKey: 'review' },
        conditions: [],
        guards: [],
        actions: [
          {
            type: 'run_workflow',
            step: 'audit',
            workflowId: WORKFLOW_ID,
            workflowVersion: 2,
            phase: 'gate',
            comment: 'always',
          },
        ],
        position: 0,
        enabled: true,
      },
      ruleId: RULE_ID,
    });
    expect(preview.dispatch).toBe('waiting');
    expect(preview.workflows).toEqual([
      {
        ruleId: RULE_ID,
        step: 'audit',
        workflowId: WORKFLOW_ID,
        workflowVersion: 2,
        workflowName: 'Audit',
        phase: 'gate',
        verdicts: [],
      },
    ]);
  });

  test('an active workflow gate reports blocked', async () => {
    const { preview } = await useCase({
      hasActiveGate: async () => true,
      gateBlockReason: async () => 'workflow gate audit is still running',
    }).execute({
      orgId: ORG,
      boardId: 'board-1',
      issueId: 'issue-1',
      rule: {
        trigger: { type: 'status_entered', statusKey: 'review' },
        conditions: [],
        guards: [],
        actions: [{ type: 'assign', target: { kind: 'actor', actorId: 'actor-1' } }],
        position: 0,
        enabled: true,
      },
    });
    expect(preview.dispatch).toBe('blocked');
  });

  test('previews workflow_settled branches with synthetic outcome/verdict events', async () => {
    const { preview } = await useCase(undefined).execute({
      orgId: ORG,
      boardId: 'board-1',
      issueId: 'issue-1',
      rule: {
        trigger: {
          type: 'workflow_settled',
          step: 'audit',
          outcomes: ['completed'],
          verdicts: ['pass'],
          statusKey: 'review',
        },
        conditions: [],
        guards: [],
        actions: [{ type: 'set_status', statusKey: 'done' }],
        position: 0,
        enabled: true,
      },
      ruleId: RULE_ID,
    });
    expect(preview.matchedRuleIds).toContain(RULE_ID);
    expect(preview.finalStatusKey).toBe('done');
  });
});
