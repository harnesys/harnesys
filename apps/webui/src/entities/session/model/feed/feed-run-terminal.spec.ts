import { describe, expect, test } from 'bun:test';
import type { SessionEvent } from '@harnesys/studio-shared';
import { splitRuns } from './feed-run-fold';

function started(runId: string): SessionEvent {
  return { type: 'run.started', attempt: 0, runId };
}

function cancelledError(runId: string): SessionEvent {
  return { type: 'error', code: 'cancelled', message: 'run cancelled', runId };
}

describe('run terminal fold', () => {
  test('a cancelled error closes the run as cancelled without an error payload', () => {
    const runs = splitRuns([started('r1'), cancelledError('r1')]);
    expect(runs).toHaveLength(1);
    expect(runs[0]?.terminal).toBe('run.cancelled');
    expect(runs[0]?.error).toBeNull();
  });

  test('a raw run.cancelled closes the run without an error payload', () => {
    const runs = splitRuns([
      started('r1'),
      { type: 'run.cancelled', reason: 'run cancelled', runId: 'r1' },
    ]);
    expect(runs[0]?.terminal).toBe('run.cancelled');
    expect(runs[0]?.error).toBeNull();
  });

  test('a failure error still closes the run with its message', () => {
    const runs = splitRuns([
      started('r1'),
      { type: 'error', code: 'boom', message: 'it broke', runId: 'r1' },
    ]);
    expect(runs[0]?.terminal).toBe('error');
    expect(runs[0]?.error).toBe('it broke');
  });

  test('a terminal from another run does not close the current run', () => {
    const runs = splitRuns([started('r1'), cancelledError('spawn-9')]);
    expect(runs).toHaveLength(1);
    expect(runs[0]?.terminal).toBeNull();
    expect(runs[0]?.error).toBeNull();
  });

  test('a terminal without a run id still closes the current run', () => {
    const runs = splitRuns([started('r1'), { type: 'error', code: 'cancelled', message: 'gone' }]);
    expect(runs[0]?.terminal).toBe('run.cancelled');
    expect(runs[0]?.error).toBeNull();
  });

  test('late events of a closed run do not start a phantom run', () => {
    const runs = splitRuns([
      started('r1'),
      { type: 'run.completed', runId: 'r1' } as SessionEvent,
      { type: 'reasoning-delta', text: 'late thought', id: 'r-1', runId: 'r1' },
      {
        type: 'model.usage',
        usage: { model: 'm', promptTokens: 1, generatedTokens: 1 },
        text: 'late answer',
        runId: 'r1',
      } as SessionEvent,
    ]);
    expect(runs).toHaveLength(1);
    expect(runs[0]?.terminal).toBe('run.completed');
  });

  test('a retried run reuses its run id without being blocked as a late event', () => {
    const runs = splitRuns([
      started('r1'),
      { type: 'run.failed', runId: 'r1' } as SessionEvent,
      { type: 'run.started', attempt: 1, runId: 'r1' },
      { type: 'text-delta', text: 'second attempt', id: 'd-1', runId: 'r1' },
      { type: 'run.completed', runId: 'r1' } as SessionEvent,
    ]);
    expect(runs).toHaveLength(2);
    expect(runs[0]?.terminal).toBe('run.failed');
    expect(runs[1]?.terminal).toBe('run.completed');
    expect(runs[1]?.segments.some((segment) => segment.kind === 'text')).toBe(true);
    expect(runs[0]?.key).not.toBe(runs[1]?.key);
  });
});
