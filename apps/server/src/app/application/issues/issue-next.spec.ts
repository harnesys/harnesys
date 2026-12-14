import { describe, expect, test } from 'bun:test';
import type { IssueEscalationWatch, IssueReason } from '@harnesys/contracts';
import {
  attempts,
  board,
  CODER,
  issue,
  NOW,
  nextFor,
  ORG,
  R1,
  R2,
  R3,
  R4,
  snapshot,
} from './issue-next.fixtures.ts';
import { buildIssueNext } from './issue-next.ts';
import { engineRefs } from './issue-rule-support.ts';

describe('buildIssueNext', () => {
  test('onSettle lists matching run_settled rules with outcomes, assign target and targetStatusKey', async () => {
    const next = await nextFor({ issue: issue({ statusKey: 'todo' }) });
    expect(next.onSettle).toEqual([
      {
        ruleId: R1,
        name: 'retry on failure',
        outcomes: ['completed', 'failed'],
        assignee: expect.objectContaining({ id: CODER.id, kind: 'agent' }),
        targetStatusKey: null,
        verdicts: null,
        noVerdict: false,
      },
      {
        ruleId: R2,
        outcomes: ['cancelled'],
        assignee: null,
        targetStatusKey: 'done',
        verdicts: null,
        noVerdict: false,
      },
    ]);
  });

  test('onSettle drops rules whose conditions do not match the issue', async () => {
    const assigned = issue({
      statusKey: 'todo',
      assigneeActorId: CODER.id,
      assignee: {
        id: CODER.id,
        kind: 'agent',
        displayName: CODER.displayName,
        handle: null,
        avatar: null,
        color: null,
        status: 'active',
      },
    });
    const next = await nextFor({ issue: assigned });
    expect(next.onSettle).toEqual([
      {
        ruleId: R2,
        outcomes: ['cancelled'],
        assignee: null,
        targetStatusKey: 'done',
        verdicts: null,
        noVerdict: false,
      },
    ]);
  });

  test('onStatusEntry evaluates the current status entry with the real cascade engine', async () => {
    const next = await nextFor({});
    expect(next.onStatusEntry).toEqual([{ ruleId: R3 }, { ruleId: R4, name: 'auto close' }]);
    expect(next.onStatusEntryStatusKey).toBe('doing');
  });

  test('a chosen statusKey projects the entry into that status', async () => {
    const facts = {
      issue: issue({ statusKey: 'todo' }),
      board: board(),
      refs: await engineRefs({
        board: board(),
        labels: { findById: async () => undefined } as never,
        snapshot,
        orgId: ORG,
      }),
      openBlockers: false,
      attempts,
      reason: null,
      escalation: null,
    };
    const chosen = buildIssueNext({ ...facts, statusEntryStatusKey: 'review' });
    expect(chosen.onStatusEntryStatusKey).toBe('review');
    expect(chosen.onStatusEntry).toEqual([{ ruleId: R4, name: 'auto close' }]);
    const idle = buildIssueNext({ ...facts, statusEntryStatusKey: 'todo' });
    expect(idle.onStatusEntryStatusKey).toBe('todo');
    expect(idle.onStatusEntry).toEqual([]);
  });

  test('cap reports the effective limit, attempts and reached flag', async () => {
    const capped = board();
    capped.statuses = capped.statuses.map((status) =>
      status.key === 'doing' ? { ...status, maxRunsPerStatus: 3 } : status,
    );
    const next = await nextFor({ boardRecord: capped });
    expect(next.cap).toEqual({ maxRunsPerStatus: 3, attempts: 3, reached: true });
    const uncapped = await nextFor({});
    expect(uncapped.cap).toEqual({ maxRunsPerStatus: 10, attempts: 3, reached: false });
  });

  test('watchdog maps the escalation watch onto the projection', async () => {
    const watch: IssueEscalationWatch = {
      policyId: 'policy-1',
      policyName: 'blocked SLA',
      scope: 'board',
      departmentId: null,
      boardId: 'board-1',
      statuses: ['doing'],
      inStatusSince: NOW,
      nextStepPosition: 0,
      nextAfterMinutes: 240,
      nextStepAt: '2026-01-01T04:00:00.000Z',
      nextActionKind: 'assign',
    };
    const next = await nextFor({});
    const withWatch = buildIssueNext({
      issue: issue(),
      board: board(),
      refs: await engineRefs({
        board: board(),
        labels: { findById: async () => undefined } as never,
        snapshot,
        orgId: ORG,
      }),
      openBlockers: false,
      attempts,
      reason: { code: 'no-rule-matched' },
      escalation: watch,
    });
    expect(next.watchdog).toBeUndefined();
    expect(withWatch.watchdog).toEqual({
      policyId: 'policy-1',
      nextActionKind: 'assign',
      nextStepAt: '2026-01-01T04:00:00.000Z',
    });
    expect(withWatch.reason).toEqual({ code: 'no-rule-matched' });
  });

  test('without a board only the non-engine parts survive', async () => {
    const reason: IssueReason = { code: 'done' };
    const next = buildIssueNext({
      issue: issue(),
      board: null,
      refs: null,
      openBlockers: false,
      attempts,
      reason,
      escalation: null,
    });
    expect(next).toEqual({ reason });
  });
});
