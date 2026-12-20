import { describe, expect, test } from 'bun:test';
import {
  formatBytes,
  formatCacheTokens,
  formatCompactCount,
  formatInteger,
  formatPercent,
  formatRunDuration,
  formatRunDurationBetween,
  formatTokenCount,
  formatWorkflowUsd,
  runUsageOf,
  sumAttemptUsage,
  summarizeRunSteps,
} from './run-format';
import { makeAttempt, makeRun, makeStep } from './run-test-fixtures';

describe('run formatting', () => {
  test('formats USD, tokens, bytes, percent and durations', () => {
    expect(formatWorkflowUsd(0)).toBe('$0.00');
    expect(formatWorkflowUsd(0.003)).toBe('$0.0030');
    expect(formatWorkflowUsd(0.125)).toBe('$0.125');
    expect(formatWorkflowUsd(12.3456)).toBe('$12.35');
    expect(formatWorkflowUsd(Number.NaN)).toBe('—');
    expect(formatWorkflowUsd(-1)).toBe('—');
    expect(formatInteger(1234567)).toBe('1,234,567');
    expect(formatTokenCount(1200)).toBe('1,200');
    expect(formatCompactCount(999)).toBe('999');
    expect(formatCompactCount(1200)).toBe('1.2K');
    expect(formatCompactCount(25000)).toBe('25K');
    expect(formatCompactCount(2_500_000)).toBe('2.5M');
    expect(formatCacheTokens(100, 20)).toBe('100 read / 20 write');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(2 * 1024 * 1024)).toBe('2.0 MB');
    expect(formatPercent(42.4)).toBe('42%');
    expect(formatPercent(150)).toBe('100%');
    expect(formatPercent(-1)).toBe('—');
    expect(formatRunDuration(1500)).toBe('1.5s');
    expect(formatRunDuration(null)).toBe('—');
    expect(
      formatRunDurationBetween(
        '2026-01-01T00:00:00.000Z',
        null,
        Date.parse('2026-01-01T00:00:05.000Z'),
      ),
    ).toBe('5.0s');
    expect(
      formatRunDurationBetween('2026-01-01T00:00:00.000Z', '2026-01-01T00:00:02.000Z', 0),
    ).toBe('2.0s');
  });

  test('summarizes step progress and attempt usage', () => {
    const steps = [
      makeStep({ status: 'ok' }),
      makeStep({ status: 'failed' }),
      makeStep({ status: 'running' }),
      makeStep({ status: 'waiting' }),
      makeStep({ status: 'skipped' }),
      makeStep({ status: 'indeterminate' }),
    ];
    const summary = summarizeRunSteps(steps);
    expect(summary.total).toBe(6);
    expect(summary.ok).toBe(1);
    expect(summary.failed).toBe(1);
    expect(summary.running).toBe(1);
    expect(summary.waiting).toBe(1);
    expect(summary.skipped).toBe(1);
    expect(summary.indeterminate).toBe(1);
    expect(summary.done).toBe(4);
    expect(summary.percent).toBe(67);
    expect(summarizeRunSteps([]).percent).toBe(0);

    const totals = sumAttemptUsage([
      makeAttempt({ costUsd: 0.05, tokens: 100, cacheReadTokens: 10, cacheWriteTokens: 2 }),
      makeAttempt({
        attempt: 2,
        costUsd: 0.1,
        tokens: 50,
        cacheReadTokens: 5,
        cacheWriteTokens: 1,
      }),
    ]);
    expect(totals).toEqual({
      costUsd: 0.15,
      tokens: 150,
      cacheReadTokens: 15,
      cacheWriteTokens: 3,
      attempts: 2,
    });
    expect(runUsageOf(makeRun()).tokens).toBe(1200);
    expect(runUsageOf(null).usd).toBe(0);
  });
});
