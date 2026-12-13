import { describe, expect, test } from 'bun:test';
import { mapNudgeSignal } from './nudge-issue.outcome.ts';

const RETRY_AT = '2026-01-01T00:10:00.000Z';

describe('mapNudgeSignal', () => {
  test('fired maps to fired without retry or message', () => {
    expect(
      mapNudgeSignal(
        { kind: 'dispatch', result: { kind: 'dispatched', runId: 'run-1', outcome: 'fired' } },
        null,
      ),
    ).toEqual({ outcome: 'fired', retryAt: null, message: null });
  });

  test('thread-busy carries issue.retryAt and tells the caller not to nudge again', () => {
    const mapped = mapNudgeSignal(
      {
        kind: 'dispatch',
        result: { kind: 'dispatched', runId: null, outcome: 'thread-busy' },
      },
      RETRY_AT,
    );
    expect(mapped.outcome).toBe('thread-busy');
    expect(mapped.retryAt).toBe(RETRY_AT);
    expect(mapped.message).toContain(`retries automatically at ${RETRY_AT}`);
    expect(mapped.message).toContain('do not nudge again');
  });

  test('failed and blocked dispatch results map to failed with a message', () => {
    expect(
      mapNudgeSignal(
        {
          kind: 'dispatch',
          result: {
            kind: 'dispatched',
            runId: null,
            outcome: 'failed',
            error: 'launch failed',
          },
        },
        null,
      ),
    ).toEqual({ outcome: 'failed', retryAt: null, message: 'launch failed' });
    expect(
      mapNudgeSignal(
        { kind: 'dispatch', result: { kind: 'blocked', notification: 'no worktree' } },
        null,
      ),
    ).toEqual({ outcome: 'failed', retryAt: null, message: 'no worktree' });
  });

  test('idempotent and active executions map to waiting', () => {
    expect(mapNudgeSignal({ kind: 'dispatch', result: { kind: 'idempotent' } }, null).outcome).toBe(
      'waiting',
    );
    const active = mapNudgeSignal({ kind: 'active', state: 'active', runId: 'run-9' }, null);
    expect(active.outcome).toBe('waiting');
    expect(active.message).toContain('active');
    expect(active.message).toContain('run-9');
    expect(mapNudgeSignal({ kind: 'race-active' }, null).outcome).toBe('waiting');
  });

  test('queued maps to queued with the capacity reason, never to waiting', () => {
    const mapped = mapNudgeSignal(
      {
        kind: 'dispatch',
        result: {
          kind: 'queued',
          runId: 'run-q',
          reason: 'queued: 3 of 3 runs busy in organization Acme, position 2',
        },
      },
      null,
    );
    expect(mapped.outcome).toBe('queued');
    expect(mapped.retryAt).toBeNull();
    expect(mapped.message).toContain('queued: 3 of 3 runs busy in organization Acme, position 2');
    expect(mapped.message).toContain('do not nudge again');
  });

  test('handoff-blocked and guard-blocked map to failed', () => {
    expect(mapNudgeSignal({ kind: 'handoff-blocked', reason: 'dirty worktree' }, null)).toEqual({
      outcome: 'failed',
      retryAt: null,
      message: 'dirty worktree',
    });
    expect(mapNudgeSignal({ kind: 'guard-blocked', reason: 'guard failed' }, null)).toEqual({
      outcome: 'failed',
      retryAt: null,
      message: 'guard failed',
    });
  });
});
