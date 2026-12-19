import { describe, expect, test } from 'bun:test';
import type { EvalTrialScoreSummary } from '@harnesys/contracts';
import { trialContributesToFailureDiagnosis, trialHasPendingGrade } from './eval-read.helpers.ts';

const SCORE: EvalTrialScoreSummary = { passed: true, score: 1, pending: false, criteria: [] };

function read(
  status: 'completed' | 'failed' | 'cancelled' | 'running',
  passed: boolean | null,
  pending = false,
) {
  return {
    latestRun: { status },
    scoreSummary: { ...SCORE, passed, pending },
  };
}

describe('experiment failure diagnosis filtering', () => {
  test('counts only failed or run_failed trials', () => {
    expect(trialContributesToFailureDiagnosis(read('completed', true))).toBe(false);
    expect(trialContributesToFailureDiagnosis(read('running', null))).toBe(false);
    expect(trialContributesToFailureDiagnosis(read('completed', false))).toBe(true);
    expect(trialContributesToFailureDiagnosis(read('failed', null))).toBe(true);
  });
});

describe('pending grade filtering', () => {
  test('counts only completed trials with missing grades', () => {
    expect(trialHasPendingGrade(read('completed', null, true))).toBe(true);
    expect(trialHasPendingGrade(read('completed', true, false))).toBe(false);
    expect(trialHasPendingGrade(read('failed', null, true))).toBe(false);
    expect(trialHasPendingGrade(read('cancelled', null, true))).toBe(false);
    expect(trialHasPendingGrade(read('running', null, true))).toBe(false);
  });
});
