import { describe, expect, test } from 'bun:test';
import { budgetUnit, defaultBudgetAmount, extendPayloadOf } from './budget-extend.ts';

const STEPS = { kind: 'steps' as const, limit: 10, used: 10, defaultExtend: 5 };
const TOKENS = { kind: 'tokens' as const, limit: 1000, used: 1000, defaultExtend: 250 };
const DEADLINE = { kind: 'deadline' as const, limit: 600000, used: 600000, defaultExtend: 150000 };

describe('budget extend controls', () => {
  test('formats units and defaults for every budget kind', () => {
    expect(budgetUnit(STEPS.kind)).toBe('steps');
    expect(defaultBudgetAmount(STEPS)).toBe(5);
    expect(budgetUnit(TOKENS.kind)).toBe('tokens');
    expect(defaultBudgetAmount(TOKENS)).toBe(250);
    expect(budgetUnit(DEADLINE.kind)).toBe('min');
    expect(defaultBudgetAmount(DEADLINE)).toBe(3);
  });

  test('builds an explicit extend payload in the budget unit', () => {
    expect(extendPayloadOf(STEPS, '7')).toEqual({ approved: true, extend: 7 });
    expect(extendPayloadOf(TOKENS, '500')).toEqual({ approved: true, extend: 500 });
    expect(extendPayloadOf(DEADLINE, '2')).toEqual({ approved: true, extend: 120000 });
  });

  test('rejects empty, non-numeric and sub-unit amounts', () => {
    expect(extendPayloadOf(STEPS, '')).toBeNull();
    expect(extendPayloadOf(STEPS, 'abc')).toBeNull();
    expect(extendPayloadOf(STEPS, '0')).toBeNull();
    expect(extendPayloadOf(STEPS, '0.5')).toBeNull();
    expect(extendPayloadOf(DEADLINE, '0.001')).toBeNull();
  });
});
