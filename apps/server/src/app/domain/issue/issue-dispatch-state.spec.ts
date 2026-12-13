import { describe, expect, test } from 'bun:test';
import { calculateIssueDispatchState, type IssueDispatchFacts } from './issue-dispatch-state.ts';

const NOW = '2026-01-01T00:00:00.000Z';

function facts(partial: Partial<IssueDispatchFacts>): IssueDispatchFacts {
  return {
    assignee: null,
    started: false,
    activeExecution: null,
    runStatus: null,
    blockedReason: null,
    retryAt: null,
    lastOutcome: null,
    now: NOW,
    ...partial,
  };
}

const agent = {
  actorId: 'actor-agent-1',
  kind: 'agent' as const,
  status: 'active' as const,
  agentId: 'agent-1',
};

describe('calculateIssueDispatchState', () => {
  test('no assignee is none', () => {
    expect(calculateIssueDispatchState(facts({}))).toEqual({ kind: 'none' });
  });

  test('a person is human regardless of active runs', () => {
    expect(
      calculateIssueDispatchState(
        facts({
          assignee: {
            actorId: 'actor-user-1',
            kind: 'user',
            status: 'active',
            agentId: null,
          },
          started: true,
        }),
      ),
    ).toEqual({ kind: 'human', actorId: 'actor-user-1' });
  });

  test('an archived agent is blocked', () => {
    expect(
      calculateIssueDispatchState(
        facts({
          assignee: { ...agent, status: 'inactive' },
          started: true,
        }),
      ),
    ).toEqual({
      kind: 'agent',
      actorId: 'actor-agent-1',
      agentId: 'agent-1',
      state: 'blocked',
      runId: null,
    });
  });

  test('an agent in a non-started column is idle', () => {
    expect(calculateIssueDispatchState(facts({ assignee: agent, started: false }))).toMatchObject({
      state: 'idle',
      runId: null,
    });
  });

  test('a reserved execution is queued and an active run follows the run status', () => {
    expect(
      calculateIssueDispatchState(
        facts({
          assignee: agent,
          started: true,
          activeExecution: { state: 'reserved', runId: null },
        }),
      ),
    ).toMatchObject({ state: 'queued', runId: null });
    expect(
      calculateIssueDispatchState(
        facts({
          assignee: agent,
          started: true,
          activeExecution: { state: 'active', runId: 'run-1' },
          runStatus: 'needs_input',
        }),
      ),
    ).toMatchObject({ state: 'needs_input', runId: 'run-1' });
    expect(
      calculateIssueDispatchState(
        facts({
          assignee: agent,
          started: true,
          activeExecution: { state: 'active', runId: 'run-2' },
          runStatus: 'waiting',
        }),
      ),
    ).toMatchObject({ state: 'waiting', runId: 'run-2' });
  });

  test('a handoff execution reports the handoff state without the old run id', () => {
    expect(
      calculateIssueDispatchState(
        facts({
          assignee: agent,
          started: true,
          activeExecution: { state: 'handoff', runId: 'run-1' },
          runStatus: 'running',
        }),
      ),
    ).toEqual({
      kind: 'agent',
      actorId: 'actor-agent-1',
      agentId: 'agent-1',
      state: 'handoff',
      runId: null,
    });
  });

  test('a live handoff in a non-started column still reports handoff', () => {
    expect(
      calculateIssueDispatchState(
        facts({
          assignee: agent,
          started: false,
          activeExecution: { state: 'handoff', runId: 'run-1' },
          runStatus: 'running',
        }),
      ),
    ).toEqual({
      kind: 'agent',
      actorId: 'actor-agent-1',
      agentId: 'agent-1',
      state: 'handoff',
      runId: null,
    });
  });

  test('blocked, failed and retry facts map to their states', () => {
    expect(
      calculateIssueDispatchState(
        facts({ assignee: agent, started: true, blockedReason: 'guard' }),
      ),
    ).toMatchObject({ state: 'blocked' });
    expect(
      calculateIssueDispatchState(facts({ assignee: agent, started: true, lastOutcome: 'failed' })),
    ).toMatchObject({ state: 'failed' });
    expect(
      calculateIssueDispatchState(
        facts({
          assignee: agent,
          started: true,
          lastOutcome: 'thread-busy',
          retryAt: '2026-01-01T00:01:00.000Z',
        }),
      ),
    ).toMatchObject({ state: 'waiting' });
  });
});
