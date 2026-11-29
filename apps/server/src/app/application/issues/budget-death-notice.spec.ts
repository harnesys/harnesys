import { expect, test } from 'bun:test';
import type { SessionEvent } from 'harnesys';
import { budgetDeathNoticeBody, isBudgetDeathNotice } from './budget-death-notice.use-case.ts';
import { budgetDeathOf } from './release-issue-execution.ts';

test('budgetDeathOf reads the budget_exceeded code off the terminal failure', () => {
  const events = [
    {
      type: 'run.failed',
      message: 'budget exhausted: steps limit 10, used 10',
      code: 'budget_exceeded',
    },
  ] as SessionEvent[];
  expect(budgetDeathOf(events)).toEqual({ message: 'budget exhausted: steps limit 10, used 10' });
});

test('budgetDeathOf ignores plain failures and other codes', () => {
  const plain = [{ type: 'run.failed', message: 'boom' }] as SessionEvent[];
  const loop = [{ type: 'run.failed', message: 'loop', code: 'loop_exceeded' }] as SessionEvent[];
  expect(budgetDeathOf(plain)).toBeUndefined();
  expect(budgetDeathOf(loop)).toBeUndefined();
});

test('the notice body carries the run id and dedups on it', () => {
  const body = budgetDeathNoticeBody('run-42', 'budget exhausted: steps limit 10, used 10');
  expect(isBudgetDeathNotice(body, 'run-42')).toBe(true);
  expect(isBudgetDeathNotice(body, 'run-43')).toBe(false);
  expect(isBudgetDeathNotice('regular comment run-42', 'run-42')).toBe(false);
});
