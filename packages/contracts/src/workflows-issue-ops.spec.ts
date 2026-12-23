import { describe, expect, test } from 'bun:test';
import { WORKFLOW_PLATFORM_EVENTS, WorkflowRunSettledPayloadSchema } from './workflows-events.ts';
import {
  WorkflowIssueAttachInputSchema,
  WorkflowIssueCreateInputSchema,
  WorkflowIssueCreateManyInputSchema,
  WorkflowIssueGetOutputSchema,
  WorkflowIssueMoveInputSchema,
  WorkflowIssueNotifyInputSchema,
  WorkflowIssueUpdateInputSchema,
  WorkflowIssueWaitInputSchema,
} from './workflows-issue-ops.ts';

const WORKFLOW_ID = '22222222-2222-4222-8222-222222222222';
const VERSION_ID = '33333333-3333-4333-8333-333333333333';
const RUN_ID = '55555555-5555-4555-8555-555555555555';
const ISSUE_ID = '77777777-7777-4777-8777-777777777777';

describe('issue operations schemas', () => {
  test('create, update, move and attach inputs validate required fields', () => {
    expect(WorkflowIssueCreateInputSchema.safeParse({ title: 'New card' }).success).toBe(true);
    expect(
      WorkflowIssueCreateInputSchema.safeParse({ title: 'Child', boardId: WORKFLOW_ID }).success,
    ).toBe(true);
    expect(WorkflowIssueCreateInputSchema.safeParse({}).success).toBe(false);
    expect(
      WorkflowIssueCreateManyInputSchema.safeParse({ items: [{ title: 'One' }, { title: 'Two' }] })
        .success,
    ).toBe(true);
    expect(WorkflowIssueUpdateInputSchema.safeParse({ issueId: ISSUE_ID }).success).toBe(true);
    expect(
      WorkflowIssueUpdateInputSchema.safeParse({ issueId: ISSUE_ID, title: 'Renamed' }).success,
    ).toBe(true);
    expect(WorkflowIssueUpdateInputSchema.safeParse({ title: 'Renamed' }).success).toBe(false);
    expect(
      WorkflowIssueMoveInputSchema.safeParse({ issueId: ISSUE_ID, statusKey: 'done' }).success,
    ).toBe(true);
    expect(
      WorkflowIssueAttachInputSchema.safeParse({
        issueId: ISSUE_ID,
        sourceId: WORKFLOW_ID,
        sourcePath: 'report.md',
      }).success,
    ).toBe(true);
    expect(
      WorkflowIssueAttachInputSchema.safeParse({
        issueId: ISSUE_ID,
        sourceRoot: '/tmp/src',
        filePath: 'report.md',
      }).success,
    ).toBe(true);
  });

  test('wait and notify inputs parse and output exposes issue and wait result', () => {
    expect(WorkflowIssueWaitInputSchema.parse({ issueIds: [ISSUE_ID] }).mode).toBe('all');
    expect(WorkflowIssueWaitInputSchema.parse({ issueId: ISSUE_ID }).mode).toBe('all');
    expect(WorkflowIssueWaitInputSchema.safeParse({}).success).toBe(false);
    expect(
      WorkflowIssueWaitInputSchema.safeParse({ issueId: ISSUE_ID, issueIds: [ISSUE_ID] }).success,
    ).toBe(false);
    expect(
      WorkflowIssueWaitInputSchema.safeParse({ issueIds: [ISSUE_ID], mode: 'some' }).success,
    ).toBe(false);
    expect(
      WorkflowIssueNotifyInputSchema.safeParse({
        title: 'Done',
        text: 'All done',
        targets: [{ kind: 'initiator' }],
      }).success,
    ).toBe(true);
    expect(
      WorkflowIssueNotifyInputSchema.safeParse({
        title: 'Done',
        text: 'All done',
        targets: [],
      }).success,
    ).toBe(false);
    expect('issue' in WorkflowIssueGetOutputSchema.shape).toBe(true);
  });
});

describe('platform workflow events', () => {
  test('declares workflow events and validates settled payload', () => {
    expect(WORKFLOW_PLATFORM_EVENTS).toContain('platform:workflows:run-started');
    expect(WORKFLOW_PLATFORM_EVENTS).toContain('platform:workflows:run-settled');
    expect(WORKFLOW_PLATFORM_EVENTS).toContain('platform:workflows:human-requested');
    expect(
      WorkflowRunSettledPayloadSchema.safeParse({
        runId: RUN_ID,
        workflowId: WORKFLOW_ID,
        versionId: VERSION_ID,
        status: 'completed',
        outcome: 'completed',
        settledAt: '2026-01-01T00:00:00Z',
      }).success,
    ).toBe(true);
    expect(
      WorkflowRunSettledPayloadSchema.safeParse({
        runId: RUN_ID,
        workflowId: WORKFLOW_ID,
        versionId: VERSION_ID,
        status: 'running',
        outcome: 'completed',
        settledAt: '2026-01-01T00:00:00Z',
      }).success,
    ).toBe(false);
  });
});
