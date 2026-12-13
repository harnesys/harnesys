import { describe, expect, test } from 'bun:test';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import { issueInStatusSince, issueReliabilityFields } from './issue-mappers.ts';

function issueRecord(overrides: Partial<IssueRecord> = {}): IssueRecord {
  return {
    id: '11111111-1111-4111-8111-000000000001',
    orgId: '22222222-2222-4222-8222-000000000001',
    boardId: '33333333-3333-4333-8333-000000000001',
    title: 'Card',
    description: '',
    statusKey: 'in_progress',
    priority: 3,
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
    statusEnteredAt: '2026-12-10T08:00:00.000Z',
    clientKey: null,
    createdAt: '2026-12-10T07:00:00.000Z',
    updatedAt: '2026-12-10T08:00:00.000Z',
    ...overrides,
  };
}

function settledExecution(overrides: Partial<IssueExecution> = {}): IssueExecution {
  return {
    id: '44444444-4444-4444-8444-000000000001',
    orgId: '22222222-2222-4222-8222-000000000001',
    issueId: '11111111-1111-4111-8111-000000000001',
    runId: '55555555-5555-4555-8555-000000000001',
    agentId: '66666666-6666-4666-8666-000000000001',
    worktreeId: null,
    correlationId: 'issue:1:in_progress:agent',
    leaseEpoch: 1,
    state: 'released',
    requestedStatus: 'in_progress',
    ruleId: '77777777-7777-4777-8777-000000000001',
    profileId: null,
    outcome: 'failed',
    stopReason: 'tool denied',
    settledAt: '2026-12-10T08:30:00.000Z',
    createdAt: '2026-12-10T08:10:00.000Z',
    updatedAt: '2026-12-10T08:30:00.000Z',
    ...overrides,
  };
}

describe('issue get reliability mapping', () => {
  test('inStatusSince follows statusEnteredAt only while the issue is open', () => {
    expect(issueInStatusSince(issueRecord())).toBe('2026-12-10T08:00:00.000Z');
    expect(issueInStatusSince(issueRecord({ statusEnteredAt: undefined }))).toBeNull();
    expect(issueInStatusSince(issueRecord({ closedAt: '2026-12-10T09:00:00.000Z' }))).toBeNull();
    expect(issueInStatusSince(issueRecord({ archivedAt: '2026-12-10T09:00:00.000Z' }))).toBeNull();
  });

  test('attempts snapshot lands under the current status and assignee agent keys', () => {
    const issue = issueRecord({
      assigneeAgentId: '88888888-8888-4888-8888-000000000001',
      assigneeActorId: '99999999-9999-4999-8999-000000000001',
    });
    const fields = issueReliabilityFields(
      issue,
      { status: 2, assignee: 1, byRule: {} },
      settledExecution(),
    );
    expect(fields.attemptsByStatus).toEqual({ in_progress: 2 });
    expect(fields.attemptsByAssignee).toEqual({
      '88888888-8888-4888-8888-000000000001': 1,
    });
    expect(fields.lastRun).toEqual({
      runId: '55555555-5555-4555-8555-000000000001',
      agentId: '66666666-6666-4666-8666-000000000001',
      requestedStatus: 'in_progress',
      outcome: 'failed',
      stopReason: 'tool denied',
      settledAt: '2026-12-10T08:30:00.000Z',
      ruleId: '77777777-7777-4777-8777-000000000001',
      verdict: null,
    });
  });

  test('lastRun carries the execution verdict', () => {
    const fields = issueReliabilityFields(
      issueRecord(),
      { status: 1, assignee: 0, byRule: {} },
      settledExecution({ verdict: 'approved' }),
    );
    expect(fields.lastRun?.verdict).toBe('approved');
  });

  test('unassigned issues report empty assignee attempts; no settled run reports null lastRun', () => {
    const fields = issueReliabilityFields(
      issueRecord(),
      { status: 0, assignee: 0, byRule: {} },
      null,
    );
    expect(fields.attemptsByAssignee).toEqual({});
    expect(fields.attemptsByStatus).toEqual({ in_progress: 0 });
    expect(fields.lastRun).toBeNull();
  });
});
