import { describe, expect, test } from 'bun:test';
import { dailyBudgetText, parseDailyBudgetInput } from './org-daily-budget';

describe('organization daily budget input', () => {
  test('blank clears the cap to null', () => {
    expect(parseDailyBudgetInput('  ')).toEqual({ ok: true, value: null });
  });

  test('accepts non-negative amounts including zero', () => {
    expect(parseDailyBudgetInput('12.5')).toEqual({ ok: true, value: 12.5 });
    expect(parseDailyBudgetInput('0')).toEqual({ ok: true, value: 0 });
  });

  test('rejects negative and non-numeric input', () => {
    expect(parseDailyBudgetInput('-1').ok).toBe(false);
    expect(parseDailyBudgetInput('ten').ok).toBe(false);
    expect(parseDailyBudgetInput('Infinity').ok).toBe(false);
  });

  test('formats stored caps for the input', () => {
    expect(dailyBudgetText(null)).toBe('');
    expect(dailyBudgetText(undefined)).toBe('');
    expect(dailyBudgetText(25)).toBe('25');
  });
});
