import { describe, expect, test } from 'bun:test';
import type { WorkflowRun } from '@harnesys/contracts';
import type { IssueWorkflowRun } from '../../domain/issue/issue-workflow-run.ts';
import {
  harness,
  ORG,
  REQUEST,
  RUN_ID,
  VERSION_ID,
  WORKFLOW_ID,
} from './board-workflow-run.fixtures.spec.ts';

describe('BoardWorkflowRunService', () => {
  test('schedules a workflow with issue snapshot + args and blocks dispatch while the gate runs', async () => {
    const h = harness();
    const started = await h.service.schedule({
      orgId: ORG,
      issue: h.getIssue(),
      board: { id: 'board-1', name: 'Board' },
      requests: [REQUEST],
      sourceToken: 'src',
    });
    expect(started).toHaveLength(1);
    expect(started[0]).toMatchObject({
      step: 'audit',
      phase: 'gate',
      status: 'running',
      workflowVersionId: VERSION_ID,
      workflowVersion: 2,
      workflowName: 'Audit',
      runId: RUN_ID,
    });
    expect(h.start.starts[0]).toMatchObject({
      origin: 'board_rule',
      workflowVersionId: VERSION_ID,
      idempotencyKey: `src:${REQUEST.ruleId}:audit`,
      confirm: true,
    });
    expect(h.start.starts[0]?.inputs).toMatchObject({
      issue: { id: 'issue-1', statusKey: 'review', title: 'Fix' },
      args: { strict: true },
    });
    expect(await h.service.hasActiveGate(ORG, 'issue-1')).toBe(true);
    expect(await h.service.gateBlockReason(ORG, h.getIssue())).toBe(
      'workflow gate audit is still running in review; wait for it to settle before dispatching',
    );
  });

  test('settles idempotently, extracts verdict and emits once', async () => {
    const h = harness();
    const emitted: IssueWorkflowRun[] = [];
    h.bus.subscribe((_orgId, run) => emitted.push(run));
    await h.service.schedule({
      orgId: ORG,
      issue: h.getIssue(),
      board: { id: 'board-1', name: 'Board' },
      requests: [REQUEST],
      sourceToken: 'src',
    });
    h.start.finish('completed', { verdict: 'pass', summary: 'ok' });
    const settled = await h.service.handleRunSettled({
      orgId: ORG,
      runId: RUN_ID,
      run: h.start.runs.get(RUN_ID) as WorkflowRun,
    });
    expect(settled).toMatchObject({
      status: 'completed',
      outcome: 'completed',
      verdict: 'pass',
      result: { verdict: 'pass', summary: 'ok' },
    });
    expect(emitted).toHaveLength(1);
    expect(
      await h.service.handleRunSettled({
        orgId: ORG,
        runId: RUN_ID,
        run: h.start.runs.get(RUN_ID) as WorkflowRun,
      }),
    ).toBeUndefined();
    expect(h.runs.rows.size).toBe(1);
  });

  test('fails the settlement when a declared verdict is missing or not allowed', async () => {
    const h = harness();
    await h.service.schedule({
      orgId: ORG,
      issue: h.getIssue(),
      board: { id: 'board-1', name: 'Board' },
      requests: [REQUEST],
    });
    h.start.finish('completed', { verdict: 'other' });
    const settled = await h.service.handleRunSettled({
      orgId: ORG,
      runId: RUN_ID,
      run: h.start.runs.get(RUN_ID) as WorkflowRun,
    });
    expect(settled?.outcome).toBe('failed');
    expect(settled?.error).toContain('not one of pass, reject');
  });

  test('cancels an active gate on move, marks stale rows handled and asks runtime to cancel', async () => {
    const h = harness();
    await h.service.schedule({
      orgId: ORG,
      issue: h.getIssue(),
      board: { id: 'board-1', name: 'Board' },
      requests: [REQUEST],
    });
    await h.service.cancelForIssue(ORG, 'issue-1', {
      phase: 'gate',
      reason: 'card moved from review to done',
      discard: true,
    });
    const first = [...h.runs.rows.values()][0];
    if (first === undefined) {
      throw new Error('expected a stored workflow run');
    }
    const row = await h.runs.findById(ORG, first.id);
    expect(row).toMatchObject({
      status: 'cancelled',
      outcome: 'cancelled',
      error: 'workflow cancelled: card moved from review to done',
    });
    expect(row?.handledAt).not.toBeNull();
    expect(h.start.cancels).toEqual([{ runId: RUN_ID, reason: 'card moved from review to done' }]);
  });

  test('reconciles running rows against the durable workflow runtime after restart', async () => {
    const h = harness();
    await h.service.schedule({
      orgId: ORG,
      issue: h.getIssue(),
      board: { id: 'board-1', name: 'Board' },
      requests: [REQUEST],
    });
    h.start.finish('completed', { verdict: 'pass' });
    const reconciled = await h.service.reconcileRunning(ORG);
    expect(reconciled).toHaveLength(1);
    expect(reconciled[0]?.outcome).toBe('completed');
  });

  test('fails closed with a failed row when the workflow is not published', async () => {
    const h = harness({ unpublished: true });
    const started = await h.service.schedule({
      orgId: ORG,
      issue: h.getIssue(),
      board: { id: 'board-1', name: 'Board' },
      requests: [REQUEST],
    });
    expect(started).toHaveLength(1);
    expect(started[0]?.outcome).toBe('failed');
    expect(started[0]?.error).toContain('version 2 is not published');
    expect(h.start.starts).toHaveLength(0);
  });

  test('card start builds inputs with the issue snapshot and returns the workflow run', async () => {
    const h = harness();
    const result = await h.service.startCard({
      orgId: ORG,
      issue: h.getIssue(),
      workflowVersionId: VERSION_ID,
      workflowVersion: 2,
      workflowName: 'Audit',
      initiator: null,
      body: {
        workflowId: WORKFLOW_ID,
        inputs: { topic: 'x' },
        comment: 'always',
        idempotencyKey: 'card-key',
        confirm: true,
      },
    });
    expect(result.run.id).toBe(RUN_ID);
    expect(h.start.starts[0]).toMatchObject({
      origin: 'issue',
      idempotencyKey: 'card-key',
      inputs: { topic: 'x', issue: { id: 'issue-1' } },
      originRef: { issueId: 'issue-1', boardId: 'board-1' },
      confirm: true,
    });
    expect(result.issueRun).toMatchObject({ step: 'card', ruleId: null, phase: 'effect' });
  });

  test('card start omits confirm when the caller did not send one', async () => {
    const h = harness();
    await h.service.startCard({
      orgId: ORG,
      issue: h.getIssue(),
      workflowVersionId: VERSION_ID,
      workflowVersion: 2,
      workflowName: 'Audit',
      initiator: null,
      body: {
        workflowId: WORKFLOW_ID,
        inputs: {},
        comment: 'always',
        idempotencyKey: 'card-key-unconfirmed',
      },
    });
    expect('confirm' in (h.start.starts[0] ?? {})).toBe(false);
  });
});
