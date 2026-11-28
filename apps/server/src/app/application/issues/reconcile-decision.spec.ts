import { describe, expect, test } from 'bun:test';
import {
  type DispatchDecisionInput,
  decideDispatch,
  FAILED_RETRY_MS,
  retryDelayForOutcome,
} from '../../domain/issue/dispatch-decision.ts';
import type { GuardFailure } from '../../domain/issue/guard.ts';
import type { IssueExecution, IssueExecutionState } from '../../domain/issue/issue-execution.ts';
import { issueExecutionCorrelationId } from '../../domain/issue/issue-execution.ts';

const NOW = '2026-01-01T00:00:00.000Z';
const NOW_MS = Date.parse(NOW);

function execution(state: IssueExecutionState, correlationId: string): IssueExecution {
  return {
    id: 'exec-1',
    orgId: 'org-1',
    issueId: 'issue-1',
    runId: state === 'reserved' ? null : 'run-1',
    agentId: 'agent-1',
    worktreeId: null,
    correlationId,
    leaseEpoch: 1,
    state,
    requestedStatus: 'in_progress',
    ruleId: null,
    profileId: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function input(parts: Partial<DispatchDecisionInput>): DispatchDecisionInput {
  return {
    issueId: 'issue-1',
    statusKey: 'in_progress',
    desiredAgentId: 'agent-1',
    guards: [],
    activeExecution: null,
    latestExecution: null,
    lastOutcome: null,
    retryAt: null,
    now: NOW,
    ...parts,
  };
}

const correlation = issueExecutionCorrelationId('issue-1', 'in_progress', 'agent-1');

describe('reconcile dispatch decision', () => {
  test('no desired agent is idle', () => {
    expect(decideDispatch(input({ desiredAgentId: null }))).toEqual({ kind: 'idle' });
  });

  test('blocking guard wins over an active execution', () => {
    const guards: GuardFailure[] = [{ reason: 'a source repository is required', onFail: 'block' }];
    expect(
      decideDispatch(input({ guards, activeExecution: execution('active', correlation) })),
    ).toEqual({ kind: 'blocked', reason: 'a source repository is required' });
  });

  test('blocking guard wins over a skip failure', () => {
    const guards: GuardFailure[] = [
      { reason: 'stale label', onFail: 'skip' },
      { reason: 'a source repository is required', onFail: 'block' },
    ];
    expect(decideDispatch(input({ guards }))).toEqual({
      kind: 'blocked',
      reason: 'a source repository is required',
    });
  });

  test('skip-only guard failure suppresses the attempt without a block reason', () => {
    const guards: GuardFailure[] = [{ reason: 'stale label', onFail: 'skip' }];
    expect(decideDispatch(input({ guards }))).toEqual({ kind: 'suppressed' });
  });

  test('suppressed wins over a would-be dispatch but not over running', () => {
    const guards: GuardFailure[] = [{ reason: 'stale label', onFail: 'skip' }];
    expect(decideDispatch(input({ guards }))).toEqual({ kind: 'suppressed' });
    expect(
      decideDispatch(input({ guards, activeExecution: execution('active', correlation) })),
    ).toEqual({ kind: 'running' });
  });

  test('released execution with fired outcome is done and never re-fires', () => {
    expect(
      decideDispatch(
        input({
          latestExecution: execution('released', correlation),
          lastOutcome: 'fired',
        }),
      ),
    ).toEqual({ kind: 'done' });
  });

  test('a different correlation for the released execution dispatches again', () => {
    expect(
      decideDispatch(
        input({
          latestExecution: execution('released', 'issue:issue-1:done:agent-1'),
          lastOutcome: 'fired',
        }),
      ),
    ).toEqual({ kind: 'dispatch', agentId: 'agent-1' });
  });

  test('busy backoff waits until retryAt elapses, then dispatches', () => {
    const delay = retryDelayForOutcome('thread-busy') ?? 0;
    const retryAt = new Date(NOW_MS + delay).toISOString();
    expect(decideDispatch(input({ lastOutcome: 'thread-busy', retryAt }))).toEqual({
      kind: 'wait',
      retryAt,
    });
    expect(
      decideDispatch(
        input({
          lastOutcome: 'thread-busy',
          retryAt,
          now: new Date(NOW_MS + 61_000).toISOString(),
        }),
      ),
    ).toEqual({ kind: 'dispatch', agentId: 'agent-1' });
  });

  test('failed outcome backoff is longer than busy', () => {
    expect(retryDelayForOutcome('failed')).toBe(FAILED_RETRY_MS);
    expect((retryDelayForOutcome('failed') ?? 0) > (retryDelayForOutcome('thread-busy') ?? 0)).toBe(
      true,
    );
    expect(retryDelayForOutcome('fired')).toBeNull();
    expect(retryDelayForOutcome('suppressed')).toBeNull();
  });
});
