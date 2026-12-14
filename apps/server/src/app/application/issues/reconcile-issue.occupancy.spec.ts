import { describe, expect, test } from 'bun:test';
import {
  assignedIssue,
  assignRule,
  executionRow,
  fixture,
  LABEL_ID,
  NOW,
  ORG,
} from './reconcile-issue.occupancy.fixtures.ts';

describe('reconcile occupancy', () => {
  test('a failed run settles the occupancy: no auto-retry, state cleared', async () => {
    const parts = fixture({
      issue: assignedIssue({ statusEnteredAt: NOW }),
      journalRows: [
        executionRow({ id: 'exec-1', outcome: 'failed', settledAt: NOW, stopReason: 'exit 1' }),
      ],
    });
    await parts.useCase.execute({ orgId: ORG, issueId: 'issue-1' });
    expect(parts.fire.requests).toHaveLength(0);
    const stored = parts.issues.rows.get('issue-1');
    expect(stored?.blockedReason).toBeNull();
    expect(stored?.retryAt).toBeNull();
  });

  test('a settled occupancy dispatches again only for a new desired agent', async () => {
    const parts = fixture({
      issue: assignedIssue({
        statusEnteredAt: NOW,
        assigneeAgentId: 'agent-2',
        assigneeActorId: 'actor-agent-2',
        assignee: {
          id: 'actor-agent-2',
          kind: 'agent',
          displayName: 'agent-2',
          handle: null,
          avatar: null,
          color: null,
          status: 'active',
        },
      }),
      journalRows: [executionRow({ id: 'exec-1', outcome: 'completed', settledAt: NOW })],
      rules: [assignRule([], 'actor-agent-2')],
    });
    await parts.useCase.execute({ orgId: ORG, issueId: 'issue-1' });
    expect(parts.fire.requests).toHaveLength(1);
  });

  test('a card guard-blocked before its first run dispatches once the guard passes', async () => {
    const parts = fixture({
      issue: assignedIssue({ statusEnteredAt: NOW }),
      rules: [assignRule([{ check: { type: 'has_label', labelId: LABEL_ID }, onFail: 'block' }])],
    });
    await parts.useCase.execute({ orgId: ORG, issueId: 'issue-1' });
    expect(parts.fire.requests).toHaveLength(0);
    expect(parts.issues.rows.get('issue-1')?.blockedReason).toBe('a required label is missing');
    expect(parts.issues.rows.get('issue-1')?.fireTrail.at(-1)?.reasonCode).toBe('blocked-by-guard');

    await parts.issues.update(ORG, 'issue-1', { labels: [LABEL_ID] });
    await parts.useCase.execute({ orgId: ORG, issueId: 'issue-1' });
    expect(parts.fire.requests).toHaveLength(1);
    expect(parts.issues.rows.get('issue-1')?.blockedReason).toBeNull();
  });

  test('the run cap blocks the reconciler dispatch and records the reason', async () => {
    const parts = fixture({
      issue: assignedIssue({ statusEnteredAt: NOW }),
      maxRunsPerStatus: 2,
      rules: [assignRule([])],
      journalRows: [
        executionRow({
          id: 'exec-1',
          outcome: 'cancelled',
          settledAt: '1969-12-31T23:00:00.000Z',
          runId: 'run-old-1',
        }),
        executionRow({
          id: 'exec-2',
          outcome: 'completed',
          settledAt: '1969-12-31T23:30:00.000Z',
          runId: 'run-old-2',
        }),
      ],
    });
    await parts.useCase.execute({ orgId: ORG, issueId: 'issue-1' });
    expect(parts.fire.requests).toHaveLength(0);
    const stored = parts.issues.rows.get('issue-1');
    expect(stored?.blockedReason).toBe('run cap reached: 2 runs in todo');
    expect(stored?.fireTrail.at(-1)?.outcome).toBe('suppressed');
  });

  test('a settle after a self handoff dispatches the current assignee once in the new column', async () => {
    const parts = fixture({
      issue: assignedIssue({ statusKey: 'in_review', statusEnteredAt: NOW }),
      journalRows: [
        executionRow({
          id: 'exec-1',
          outcome: 'completed',
          settledAt: NOW,
          requestedStatus: 'in_progress',
        }),
      ],
      rules: [assignRule([], 'actor-agent-1', 'in_review')],
    });
    await parts.useCase.execute({ orgId: ORG, issueId: 'issue-1' });
    await parts.useCase.execute({ orgId: ORG, issueId: 'issue-1' });
    expect(parts.fire.requests).toHaveLength(1);
    expect(parts.fire.requests[0]?.agentId).toBe('agent-1');
  });

  test('a completed run in the same column does not dispatch a second run', async () => {
    const parts = fixture({
      issue: assignedIssue({ statusKey: 'in_review', statusEnteredAt: NOW }),
      journalRows: [
        executionRow({
          id: 'exec-1',
          outcome: 'completed',
          settledAt: NOW,
          requestedStatus: 'in_review',
        }),
      ],
      rules: [assignRule([], 'actor-agent-1', 'in_review')],
    });
    await parts.useCase.execute({ orgId: ORG, issueId: 'issue-1' });
    expect(parts.fire.requests).toHaveLength(0);
  });

  test('a failing onReserved assignment releases the reservation and keeps the card', async () => {
    const parts = fixture({
      issue: assignedIssue({ statusEnteredAt: NOW }),
      rules: [assignRule([])],
      failingAssignment: true,
    });
    await parts.useCase.execute({ orgId: ORG, issueId: 'issue-1' });
    expect(parts.fire.requests).toHaveLength(0);
    const reservations = [...parts.executions.rows.values()];
    expect(reservations).toHaveLength(1);
    expect(reservations[0]?.state).toBe('released');
    expect(await parts.executions.findActiveByIssue(ORG, 'issue-1')).toBeNull();
  });

  test('a capacity-queued card keeps its active execution and dispatches no second run', async () => {
    const parts = fixture({
      issue: assignedIssue({
        statusEnteredAt: NOW,
        fireTrail: [
          {
            agentId: 'agent-1',
            statusKey: 'todo',
            reason: 'rule',
            outcome: 'queued',
            runId: 'run-queued',
            at: NOW,
          },
        ],
      }),
      executionRows: [executionRow({ id: 'exec-queued', state: 'active', runId: 'run-queued' })],
      rules: [assignRule([])],
    });
    await parts.useCase.execute({ orgId: ORG, issueId: 'issue-1' });
    expect(parts.fire.requests).toHaveLength(0);
    expect(parts.executions.rows.get('exec-queued')?.state).toBe('active');
    expect(parts.executions.rows.size).toBe(1);
  });

  test('a blocked dispatch result records the retry window', async () => {
    const parts = fixture({
      issue: assignedIssue({ statusEnteredAt: NOW, sourceId: 'src-missing', branch: 'main' }),
      rules: [assignRule([])],
    });
    await parts.useCase.execute({ orgId: ORG, issueId: 'issue-1' });
    const stored = parts.issues.rows.get('issue-1');
    expect(parts.fire.requests).toHaveLength(0);
    expect(stored?.retryAt).not.toBeNull();
    expect(stored?.blockedReason).toBeNull();
    expect(stored?.fireTrail.at(-1)?.outcome).toBe('failed');
  });

  test('a legacy card without a status anchor keeps the correlation logic', async () => {
    const parts = fixture({
      issue: assignedIssue({
        statusEnteredAt: null,
        fireTrail: [
          { agentId: 'agent-1', statusKey: 'todo', reason: 'rule', outcome: 'fired', at: NOW },
        ],
      }),
      executionRows: [executionRow({ id: 'exec-1', state: 'released' })],
    });
    await parts.useCase.execute({ orgId: ORG, issueId: 'issue-1' });
    expect(parts.fire.requests).toHaveLength(0);
    expect(parts.issues.rows.get('issue-1')?.blockedReason).toBeNull();
  });
});
