import { describe, expect, test } from 'bun:test';
import {
  createLoopGuardState,
  MAX_FAILURE_PREVIEW_CHARS,
  NUDGE_AFTER_IDENTICAL_CALLS,
  NUDGE_AFTER_SAME_FAILURES,
  recordToolCall,
  recordToolResult,
  resetToolResultFailures,
  STOP_AFTER_IDENTICAL_CALLS,
  STOP_AFTER_SAME_FAILURES,
  toolCallSignature,
} from './loop-guard.ts';

describe('loop guard', () => {
  test('signature ignores key order and streak drives nudge and stop', () => {
    expect(toolCallSignature('read', { path: 'a', offset: 1 })).toBe(
      toolCallSignature('read', { offset: 1, path: 'a' }),
    );
    expect(toolCallSignature('read', { path: 'a' })).not.toBe(
      toolCallSignature('read', { path: 'b' }),
    );

    const guard = createLoopGuardState();
    const sig = toolCallSignature('read', { path: 'a' });
    for (let i = 0; i < NUDGE_AFTER_IDENTICAL_CALLS; i += 1) {
      recordToolCall(guard, 'read', sig);
    }
    expect(guard.streak).toBe(NUDGE_AFTER_IDENTICAL_CALLS);

    for (let i = 0; i < STOP_AFTER_IDENTICAL_CALLS - NUDGE_AFTER_IDENTICAL_CALLS; i += 1) {
      recordToolCall(guard, 'read', sig);
    }
    expect(guard.streak).toBe(STOP_AFTER_IDENTICAL_CALLS);

    recordToolCall(guard, 'read', toolCallSignature('read', { path: 'b' }));
    expect(guard.streak).toBe(1);
    expect(guard.tool).toBe('read');
  });

  test('same failure streak counts normalized errors and resets on change or success', () => {
    expect(NUDGE_AFTER_SAME_FAILURES).toBe(2);
    expect(STOP_AFTER_SAME_FAILURES).toBe(5);

    const guard = createLoopGuardState();
    const error = "must have required property 'spec' — at (root)";
    recordToolResult(guard, 'validate', `  ${error}\n`);
    expect(guard.failureStreak).toBe(1);
    expect(guard.failureTool).toBe('validate');
    expect(guard.failureError).toBe(error);

    recordToolResult(guard, 'validate', error);
    expect(guard.failureStreak).toBe(2);

    recordToolResult(guard, 'validate', 'must be object — at /spec');
    expect(guard.failureStreak).toBe(1);
    expect(guard.failureError).toBe('must be object — at /spec');

    recordToolResult(guard, 'other', 'must be object — at /spec');
    expect(guard.failureStreak).toBe(1);
    expect(guard.failureTool).toBe('other');

    recordToolResult(guard, 'other');
    expect(guard.failureStreak).toBe(0);
    expect(guard.failureTool).toBe('');
    expect(guard.failureError).toBe('');

    recordToolResult(guard, 'other', 'boom');
    expect(guard.failureStreak).toBe(1);
    resetToolResultFailures(guard);
    expect(guard.failureStreak).toBe(0);
  });

  test('failure preview collapses whitespace and stays bounded', () => {
    const guard = createLoopGuardState();
    recordToolResult(guard, 'x', `  ${'alpha \n beta '.repeat(80)}`);
    expect(guard.failureError.length).toBeLessThanOrEqual(MAX_FAILURE_PREVIEW_CHARS);
    expect(guard.failureError).not.toContain('\n');
    expect(guard.failureError.endsWith('…')).toBe(true);
  });
});
