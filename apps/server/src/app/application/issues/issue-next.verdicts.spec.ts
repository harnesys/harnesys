import { describe, expect, test } from 'bun:test';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { RuleDirectorySnapshot } from '../../domain/issue/rule-targets.ts';
import { buildIssueNext } from './issue-next.ts';
import { engineRefs } from './issue-rule-support.ts';

const ORG = 'org-1';
const NOW = '2026-01-01T00:00:00.000Z';
const RULE = '55555555-5555-4555-8555-555555555555';

const snapshot: RuleDirectorySnapshot = {
  actors: [],
  agents: [],
  departments: [],
  memberships: [],
  orgRoleActorIds: { owner: [], admin: [] },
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
    statuses: [
      { key: 'doing', label: 'Doing', category: 'started', order: 0, isEntry: true },
      { key: 'done', label: 'Done', category: 'finished', order: 1, isEntry: false },
    ],
    rules: [
      {
        id: RULE,
        trigger: { type: 'run_settled', outcomes: ['completed'], verdicts: ['approved'] },
        conditions: [],
        guards: [],
        actions: [{ type: 'set_status', statusKey: 'done' }],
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

describe('buildIssueNext verdict edges', () => {
  test('lists verdict-filtered edges with their verdicts and ignores the filter', async () => {
    const boardRecord = board();
    const next = buildIssueNext({
      issue: issue(),
      board: boardRecord,
      refs: await engineRefs({
        board: boardRecord,
        labels: { findById: async () => undefined } as never,
        snapshot,
        orgId: ORG,
      }),
      openBlockers: false,
      attempts: { status: 0, assignee: 0, byRule: {} },
      reason: null,
      escalation: null,
    });
    expect(next.onSettle).toEqual([
      {
        ruleId: RULE,
        outcomes: ['completed'],
        assignee: null,
        targetStatusKey: 'done',
        verdicts: ['approved'],
        noVerdict: false,
      },
    ]);
  });

  test('reports a no-verdict edge with noVerdict and still lists it before any verdict exists', async () => {
    const boardRecord = board();
    boardRecord.rules = boardRecord.rules.map((rule) => ({
      ...rule,
      trigger: { type: 'run_settled', outcomes: ['completed'], noVerdict: true },
    }));
    const next = buildIssueNext({
      issue: issue(),
      board: boardRecord,
      refs: await engineRefs({
        board: boardRecord,
        labels: { findById: async () => undefined } as never,
        snapshot,
        orgId: ORG,
      }),
      openBlockers: false,
      attempts: { status: 0, assignee: 0, byRule: {} },
      reason: null,
      escalation: null,
    });
    expect(next.onSettle).toEqual([
      {
        ruleId: RULE,
        outcomes: ['completed'],
        assignee: null,
        targetStatusKey: 'done',
        verdicts: null,
        noVerdict: true,
      },
    ]);
  });
});
