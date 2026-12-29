import { describe, expect, test } from 'bun:test';
import type { BoardRuleRecord, BoardStatusRecord } from '../../domain/issue/board.ts';
import type { IssueWorkflowRun } from '../../domain/issue/issue-workflow-run.ts';
import {
  harness,
  insertIssue,
  NOW,
  ORG,
  REVIEW_WORK_STATUSES,
  rulesFor,
} from './run-settled-rules.fixtures.ts';

function workflowRules(): BoardRuleRecord[] {
  return [
    {
      id: 'rule-workflow-blocked',
      trigger: {
        type: 'workflow_settled',
        step: 'wf-build',
        outcomes: ['completed'],
        statusKey: 'doing',
        verdicts: ['blocked'],
      },
      conditions: [],
      guards: [],
      actions: [{ type: 'set_status', statusKey: 'todo' }],
      position: 0,
      enabled: true,
      createdByUserId: null,
      createdByActorId: null,
      createdAt: NOW,
    },
    {
      id: 'rule-todo-executor',
      trigger: { type: 'status_entered', statusKey: 'todo' },
      conditions: [],
      guards: [],
      actions: [{ type: 'assign', target: { kind: 'actor', actorId: 'actor-agent-1' } }],
      position: 1,
      enabled: true,
      createdByUserId: null,
      createdByActorId: null,
      createdAt: NOW,
    },
  ];
}

function workflowRun(overrides: Partial<IssueWorkflowRun> = {}): IssueWorkflowRun {
  return {
    id: 'issue-wf-run-1',
    orgId: ORG,
    boardId: 'board-1',
    issueId: 'issue-1',
    ruleId: 'rule-step-run',
    step: 'wf-build',
    phase: 'gate',
    workflowId: 'workflow-1',
    workflowVersionId: 'version-1',
    workflowVersion: 1,
    workflowName: 'Build',
    runId: 'run-wf-1',
    requestedStatus: 'doing',
    status: 'completed',
    outcome: 'completed',
    verdict: 'blocked',
    result: null,
    error: null,
    matchedRuleId: 'rule-workflow-blocked',
    handledAt: null,
    idempotencyKey: 'key-1',
    comment: 'always',
    verdicts: ['blocked'],
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

const STARTED_STATUSES: BoardStatusRecord[] = [
  { key: 'todo', label: 'Todo', category: 'started', order: 0, isEntry: true },
  { key: 'doing', label: 'Doing', category: 'started', order: 1, isEntry: false },
  { key: 'done', label: 'Done', category: 'finished', order: 2, isEntry: false },
];

describe('RunSettledRulesUseCase resumed workflow settlements', () => {
  test('continues a partially applied settlement and dispatches the next owner', async () => {
    const h = harness(workflowRules(), undefined, undefined, STARTED_STATUSES);
    await insertIssue(h, {
      statusKey: 'todo',
      assigneeAgentId: null,
      assigneeActorId: null,
      sourceId: null,
      branch: null,
    });
    const route = await h.useCase.handleWorkflowSettled(ORG, workflowRun());
    expect(route).toEqual({
      kind: 'matched',
      matchedRuleIds: ['rule-workflow-blocked', 'rule-todo-executor'],
    });
    const stored = await h.issues.findById(ORG, 'issue-1');
    expect(stored).toMatchObject({
      statusKey: 'todo',
      assigneeAgentId: 'agent-1',
      assigneeActorId: 'actor-agent-1',
    });
    expect(h.fire.requests).toHaveLength(1);
    expect(h.fire.requests[0]?.agentId).toBe('agent-1');
  });

  test('does not override a card that moved elsewhere before the retry', async () => {
    const rules = rulesFor(
      {
        type: 'workflow_settled',
        step: 'audit',
        outcomes: ['completed'],
        statusKey: 'review',
        verdicts: ['rejected'],
      },
      [{ type: 'set_status', statusKey: 'work' }],
    );
    const h = harness(rules, undefined, undefined, REVIEW_WORK_STATUSES);
    await insertIssue(h, {
      statusKey: 'done',
      assigneeAgentId: null,
      assigneeActorId: null,
      sourceId: null,
      branch: null,
    });
    const route = await h.useCase.handleWorkflowSettled(
      ORG,
      workflowRun({
        step: 'audit',
        requestedStatus: 'review',
        verdict: 'rejected',
        matchedRuleId: 'rule-1',
        verdicts: ['rejected'],
      }),
    );
    expect(route).toEqual({ kind: 'stale' });
    const stored = await h.issues.findById(ORG, 'issue-1');
    expect(stored?.statusKey).toBe('done');
    expect(h.fire.requests).toHaveLength(0);
  });
});
