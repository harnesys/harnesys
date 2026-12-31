import { describe, expect, test } from 'bun:test';
import type { IssuePublic, IssueWorkflowRunPublic } from '@harnesys/contracts';
import {
  confirmedIssueWorkflowRunBody,
  issueWorkflowSnapshotPreview,
  newCardWorkflowIdempotencyKey,
  parseWorkflowArgs,
  workflowRunMeta,
  workflowRunOutcomeLabel,
  workflowRunResultText,
} from './issue-workflow-runs';

const NOW = '2026-12-03T00:00:00.000Z';

function issue(): IssuePublic {
  return {
    id: 'issue-1',
    boardId: 'board-1',
    title: 'Fix',
    description: '',
    statusKey: 'doing',
    priority: 2,
    type: 'task',
    assigneeActorId: null,
    assigneeKind: 'none',
    assignee: null,
    assignedBy: null,
    assignedAt: null,
    createdBy: null,
    dispatch: { kind: 'none' },
    labels: ['l1', 'l2'],
    parentIssueId: null,
    startDate: null,
    dueDate: null,
    closedAt: null,
    fireTrail: [],
    blockedReason: null,
    retryAt: null,
    sourceId: 'source-1',
    workspaceSubpath: null,
    branch: 'main',
    worktreeOnStatus: null,
    archivedAt: null,
    worktree: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function run(parts: Partial<IssueWorkflowRunPublic> = {}): IssueWorkflowRunPublic {
  return {
    id: 'run-row-1',
    step: 'audit',
    ruleId: 'rule-1',
    phase: 'gate',
    workflowId: '99999999-9999-4999-8999-999999999999',
    workflowVersionId: '88888888-8888-4888-8888-888888888888',
    workflowVersion: 2,
    workflowName: 'Audit',
    runId: '77777777-7777-4777-8777-777777777777',
    requestedStatus: 'review',
    status: 'completed',
    outcome: 'completed',
    verdict: 'pass',
    result: { verdict: 'pass' },
    createdAt: NOW,
    updatedAt: NOW,
    ...parts,
  };
}

describe('issue workflow run model helpers', () => {
  test('parses JSON object arguments and rejects invalid or non-object input', () => {
    expect(parseWorkflowArgs('')).toEqual({ ok: true, value: {} });
    expect(parseWorkflowArgs('{"strict":true}')).toEqual({ ok: true, value: { strict: true } });
    expect(parseWorkflowArgs('[]')).toEqual({
      ok: false,
      error: 'Arguments must be a JSON object.',
    });
    expect(parseWorkflowArgs('{bad')).toEqual({
      ok: false,
      error: 'Arguments must be valid JSON.',
    });
  });

  test('confirms card workflow starts and includes the selected version only when set', () => {
    expect(
      confirmedIssueWorkflowRunBody({
        workflowId: 'wf-1',
        inputs: { args: { strict: true } },
        idempotencyKey: 'card-key',
        comment: 'always',
      }),
    ).toEqual({
      workflowId: 'wf-1',
      inputs: { args: { strict: true } },
      idempotencyKey: 'card-key',
      comment: 'always',
      confirm: true,
    });
    expect(
      confirmedIssueWorkflowRunBody({
        workflowId: 'wf-1',
        versionId: 'version-1',
        inputs: {},
        idempotencyKey: 'card-key-2',
        comment: 'never',
      }),
    ).toEqual({
      workflowId: 'wf-1',
      versionId: 'version-1',
      inputs: {},
      idempotencyKey: 'card-key-2',
      comment: 'never',
      confirm: true,
    });
  });

  test('generates a fresh card idempotency key per intentional start', () => {
    const first = newCardWorkflowIdempotencyKey();
    const second = newCardWorkflowIdempotencyKey();
    expect(first).toMatch(/^card-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    expect(first).not.toBe(second);
  });

  test('projects the issue snapshot preview', () => {
    expect(issueWorkflowSnapshotPreview(issue())).toEqual({
      id: 'issue-1',
      boardId: 'board-1',
      statusKey: 'doing',
      title: 'Fix',
      labels: 2,
      assignee: null,
      sourceId: 'source-1',
      branch: 'main',
    });
  });

  test('formats run outcome, result and metadata', () => {
    expect(workflowRunOutcomeLabel(run())).toBe('completed');
    expect(workflowRunOutcomeLabel(run({ status: 'running', outcome: null }))).toBe('running');
    expect(workflowRunOutcomeLabel(run({ status: 'failed', outcome: 'failed' }))).toBe('failed');
    expect(workflowRunResultText({ verdict: 'pass' })).toBe('{\n  "verdict": "pass"\n}');
    expect(workflowRunResultText(null)).toBeNull();
    expect(workflowRunMeta(run(), 'now')).toEqual(['gate', 'Audit', 'v2', 'now']);
    expect(
      workflowRunMeta(run({ workflowName: undefined, workflowVersion: undefined }), 'now'),
    ).toEqual(['gate', '99999999', 'now']);
  });
});
