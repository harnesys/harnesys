import { describe, expect, test } from 'bun:test';
import type { SessionEvent } from 'harnesys';
import { issueRunOutcomeOf, issueRunStopReasonOf } from './issue-run-outcome.ts';

function cancelled(reason: string, code?: string): SessionEvent {
  return { type: 'run.cancelled', reason, ...(code === undefined ? {} : { code }) } as SessionEvent;
}

describe('issueRunOutcomeOf', () => {
  test('applies budget, failure, cancellation and completion priority with the latest per type', () => {
    expect(
      issueRunOutcomeOf([
        { type: 'run.failed', message: 'first' },
        { type: 'run.completed', text: 'done' },
        { type: 'run.failed', message: 'second', code: 'loop_exceeded' },
      ]),
    ).toEqual({ kind: 'failed', message: 'second', code: 'loop_exceeded' });
    expect(issueRunOutcomeOf([{ type: 'run.cancelled', reason: 'stop' }])).toEqual({
      kind: 'cancelled',
      message: 'stop',
    });
    expect(
      issueRunOutcomeOf([
        { type: 'run.completed', text: 'done' },
        { type: 'done', text: 'finished' },
      ]),
    ).toEqual({ kind: 'completed', message: 'finished' });
    expect(
      issueRunOutcomeOf([
        { type: 'run.failed', message: 'boom' },
        { type: 'run.failed', message: 'budget exhausted', code: 'budget_exceeded' },
        { type: 'run.completed', text: 'late' },
      ]),
    ).toEqual({ kind: 'budget-exhausted', message: 'budget exhausted', code: 'budget_exceeded' });
    expect(issueRunOutcomeOf([cancelled('budget exhausted', 'budget_exceeded')])).toEqual({
      kind: 'budget-exhausted',
      message: 'budget exhausted',
      code: 'budget_exceeded',
    });
    expect(issueRunOutcomeOf([{ type: 'run.started', attempt: 1 }])).toBeNull();
  });
});

describe('issueRunStopReasonOf', () => {
  test('keeps the cause for a failed or budget-exhausted settle and drops it for completed', () => {
    expect(issueRunStopReasonOf({ kind: 'completed', message: 'done' })).toBeNull();
    expect(issueRunStopReasonOf({ kind: 'cancelled', message: 'stop' })).toBe('stop');
    expect(issueRunStopReasonOf({ kind: 'failed', message: 'boom' })).toBe('boom');
    expect(issueRunStopReasonOf({ kind: 'budget-exhausted', message: 'budget exhausted' })).toBe(
      'budget exhausted',
    );
    expect(issueRunStopReasonOf({ kind: 'budget-exhausted' })).toBe('budget exhausted');
    expect(issueRunStopReasonOf({ kind: 'failed' })).toBeNull();
  });
});
