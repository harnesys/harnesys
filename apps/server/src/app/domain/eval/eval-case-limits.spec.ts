import { describe, expect, test } from 'bun:test';
import { exceededEvalCaseLimit } from './eval-case-limits.ts';

describe('exceededEvalCaseLimit', () => {
  test('allows usage up to the configured maximum', () => {
    expect(
      exceededEvalCaseLimit({ steps: 3, costUsd: 0.5 }, { maxSteps: 3, maxCostUsd: 0.5 }),
    ).toBeNull();
  });

  test('flags maxSteps strictly above the limit', () => {
    expect(exceededEvalCaseLimit({ steps: 4, costUsd: 0.1 }, { maxSteps: 3 })).toEqual({
      limit: 'maxSteps',
      actual: 4,
      allowed: 3,
    });
  });

  test('flags cumulative maxCostUsd strictly above the limit', () => {
    expect(exceededEvalCaseLimit({ steps: 1, costUsd: 0.51 }, { maxCostUsd: 0.5 })).toEqual({
      limit: 'maxCostUsd',
      actual: 0.51,
      allowed: 0.5,
    });
  });

  test('skips cost checks while cost is unavailable', () => {
    expect(exceededEvalCaseLimit({ steps: 1, costUsd: null }, { maxCostUsd: 0 })).toBeNull();
  });

  test('returns null without limits', () => {
    expect(exceededEvalCaseLimit({ steps: 100, costUsd: 10 }, undefined)).toBeNull();
  });
});
