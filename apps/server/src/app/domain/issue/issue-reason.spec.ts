import { describe, expect, test } from 'bun:test';
import type { GuardOnFail } from '@harnesys/contracts';
import type { GuardFailure } from './guard.ts';
import {
  type IssueReasonInput,
  type IssueReasonSettledRun,
  resolveIssueReason,
} from './issue-reason.ts';

const ANCHOR = '2026-01-01T00:00:00.000Z';

function input(parts: Partial<IssueReasonInput> = {}): IssueReasonInput {
  return {
    statusKey: 'in-progress',
    statusCategory: 'started',
    closedAt: null,
    archivedAt: null,
    assigneeKind: 'agent',
    hasActiveRun: false,
    occupancy: { kind: 'awaiting-first-run', agentId: null },
    cap: null,
    capacity: null,
    hasOpenBlockers: false,
    guardFailures: [],
    settledRun: null,
    desiredAgentId: 'agent-1',
    ...parts,
  };
}

function settledRun(parts: Partial<IssueReasonSettledRun> = {}): IssueReasonSettledRun {
  return { outcome: 'completed', ruleMatched: false, ruleAssigned: false, ...parts };
}

function guardFailure(reason: string, onFail: GuardOnFail = 'block'): GuardFailure {
  return { reason, onFail };
}

describe('resolveIssueReason', () => {
  test('done for archived, closed and terminal status', () => {
    expect(resolveIssueReason(input({ archivedAt: ANCHOR }))?.code).toBe('done');
    expect(resolveIssueReason(input({ closedAt: ANCHOR }))?.code).toBe('done');
    expect(
      resolveIssueReason(input({ statusCategory: 'finished', statusKey: 'shipped' }))?.code,
    ).toBe('done');
    expect(
      resolveIssueReason(input({ statusCategory: 'cancelled', statusKey: 'dropped' }))?.code,
    ).toBe('done');
  });

  test('done beats running and blockers', () => {
    expect(
      resolveIssueReason(input({ archivedAt: ANCHOR, hasActiveRun: true, hasOpenBlockers: true }))
        ?.code,
    ).toBe('done');
  });

  test('running for an in-flight run', () => {
    expect(resolveIssueReason(input({ hasActiveRun: true }))?.code).toBe('running');
    expect(
      resolveIssueReason(input({ occupancy: { kind: 'running', agentId: 'agent-1' } }))?.code,
    ).toBe('running');
  });

  test('status-not-started for backlog category, above blockers', () => {
    expect(
      resolveIssueReason(
        input({ statusCategory: 'backlog', statusKey: 'triage', hasOpenBlockers: true }),
      )?.code,
    ).toBe('status-not-started');
  });

  test('cap-reached above blockers and guards', () => {
    expect(
      resolveIssueReason(
        input({
          cap: { attempts: 10, limit: 10, detail: 'run cap reached: 10 runs in in-progress' },
          hasOpenBlockers: true,
          guardFailures: [guardFailure('missing branch')],
        }),
      ),
    ).toEqual({
      code: 'cap-reached',
      detail: 'run cap reached: 10 runs in in-progress',
    });
  });

  test('waiting-blockers wins over failed guard when both are true', () => {
    expect(
      resolveIssueReason(
        input({
          hasOpenBlockers: true,
          guardFailures: [guardFailure('a required label is missing')],
        }),
      )?.code,
    ).toBe('waiting-blockers');
  });

  test('blocked-by-guard from blocking guard failures, detail joined', () => {
    expect(
      resolveIssueReason(
        input({
          guardFailures: [
            guardFailure('a source repository is required'),
            guardFailure('optional skip', 'skip'),
          ],
        }),
      ),
    ).toEqual({ code: 'blocked-by-guard', detail: 'a source repository is required' });
  });

  test('assignee-is-human above run outcome codes', () => {
    expect(
      resolveIssueReason(
        input({ assigneeKind: 'user', settledRun: settledRun({ outcome: 'failed' }) }),
      )?.code,
    ).toBe('assignee-is-human');
  });

  test('completed run in a working status is completed-awaiting-transition, not done', () => {
    expect(
      resolveIssueReason(
        input({ occupancy: { kind: 'settled', agentId: 'agent-1' }, settledRun: settledRun() }),
      ),
    ).toEqual({
      code: 'completed-awaiting-transition',
      detail: 'run completed but the card has not left the status',
    });
  });

  test('failed-no-rule for failed run without a matching rule', () => {
    expect(
      resolveIssueReason(
        input({
          occupancy: { kind: 'settled', agentId: 'agent-1' },
          settledRun: settledRun({ outcome: 'failed' }),
        }),
      )?.code,
    ).toBe('failed-no-rule');
    expect(
      resolveIssueReason(
        input({
          occupancy: { kind: 'settled', agentId: 'agent-1' },
          settledRun: settledRun({ outcome: 'budget-exhausted' }),
        }),
      )?.code,
    ).toBe('failed-no-rule');
  });

  test('no-rule-matched when a matched rule assigns no executor', () => {
    expect(
      resolveIssueReason(
        input({
          occupancy: { kind: 'settled', agentId: 'agent-1' },
          settledRun: settledRun({ outcome: 'failed', ruleMatched: true, ruleAssigned: false }),
        }),
      ),
    ).toEqual({ code: 'no-rule-matched', detail: 'no matched rule assigned an executor' });
  });

  test('no-rule-matched when no rule picks the current status', () => {
    expect(resolveIssueReason(input({ desiredAgentId: null }))).toEqual({
      code: 'no-rule-matched',
      detail: 'no rule matches the current status',
    });
  });

  test('same-assignee for a settled occupancy owned by the desired agent', () => {
    expect(
      resolveIssueReason(
        input({
          occupancy: { kind: 'settled', agentId: 'agent-1' },
          settledRun: settledRun({ outcome: 'failed', ruleMatched: true, ruleAssigned: true }),
          desiredAgentId: 'agent-1',
        }),
      )?.code,
    ).toBe('same-assignee');
  });

  test('null while dispatch to a fresh agent is pending', () => {
    expect(
      resolveIssueReason(
        input({
          occupancy: { kind: 'settled', agentId: 'agent-1' },
          settledRun: settledRun({ outcome: 'failed', ruleMatched: true, ruleAssigned: true }),
          desiredAgentId: 'agent-2',
        }),
      ),
    ).toBeNull();
    expect(
      resolveIssueReason(input({ occupancy: { kind: 'awaiting-first-run', agentId: null } })),
    ).toBeNull();
  });

  test('cancelled run without a matching rule falls to no-rule-matched', () => {
    expect(
      resolveIssueReason(
        input({
          occupancy: { kind: 'settled', agentId: 'agent-1' },
          settledRun: settledRun({ outcome: 'cancelled', ruleMatched: false }),
          desiredAgentId: null,
        }),
      )?.code,
    ).toBe('no-rule-matched');
  });
});
