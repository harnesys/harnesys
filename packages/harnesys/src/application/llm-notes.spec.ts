import { describe, expect, test } from 'bun:test';
import { budgetNote, budgetPolicyNote } from './llm-notes.ts';

describe('budgetNote', () => {
  test('shows the remainder of the run', () => {
    const note = budgetNote({ stepsLeft: 6, stepsTotal: 10, msLeft: 600000 });
    expect(note.tag).toBe('budget');
    expect(note.text).toBe(
      'steps remaining: 6/10 · time remaining: ~10 min. This budget is fixed for the whole run — no more steps are granted after it. Plan the work to fit and wrap up before the last step.',
    );
  });

  test('shows token totals against the quota', () => {
    const note = budgetNote({ stepsLeft: 6, stepsTotal: 10, tokensLeft: 800, tokensTotal: 1000 });
    expect(note.text).toContain('tokens remaining: ~800/1000');
  });

  test('prints an extendable ask policy instead of a hard cap', () => {
    const note = budgetNote({ stepsLeft: 6, stepsTotal: 10 }, false, 'own', {
      policy: 'ask',
      extendDefaultPct: 25,
    });
    expect(note.text).toContain('Budget policy: ask');
    expect(note.text).toContain('+25% of the limit');
    expect(note.text).not.toContain('no more steps are granted');
  });

  test('prints a hard cap for the error policy', () => {
    const note = budgetNote({ stepsLeft: 6, stepsTotal: 10 }, false, 'own', {
      policy: 'error',
      extendDefaultPct: 25,
    });
    expect(note.text).toContain('This budget is a hard limit');
    expect(note.text).not.toContain('Budget policy: ask');
  });

  test('names the parent as the source for sandboxed children', () => {
    const note = budgetNote({ stepsLeft: 19, stepsTotal: 20 }, false, 'parent');
    expect(note.text.startsWith('Budget was set by your parent agent for this run')).toBe(true);
  });

  test('warns the model when the run is close to the limit', () => {
    const note = budgetNote({ stepsLeft: 3, stepsTotal: 10, warn: 'soon' });
    expect(note.text).toBe(
      'steps remaining: 3/10 — finish the current work, update the plan, summarize what remains.',
    );
  });

  test('marks the last step', () => {
    const note = budgetNote({ stepsLeft: 1, stepsTotal: 10, warn: 'last' });
    expect(note.text).toBe(
      'steps remaining: 1/10 — this is your last step: write your final report now.',
    );
  });

  test('the closing note wins over the warning', () => {
    const note = budgetNote({ stepsLeft: 1, stepsTotal: 10, warn: 'last' }, true);
    expect(note.text).toContain('This is your last step and no tools are available.');
  });

  test('token and time exhaustion do not claim it is the literal last step', () => {
    const note = budgetNote({
      stepsLeft: 4,
      stepsTotal: 10,
      tokensLeft: 20,
      tokensTotal: 1000,
      warn: 'last',
      warnCause: 'tokens',
    });
    expect(note.text).toContain('budget is nearly exhausted');
    expect(note.text).not.toContain('this is your last step');
  });

  test('policy note carries limits and policy without per-call counters', () => {
    const ask = budgetPolicyNote({ stepsTotal: 50, tokensTotal: 1000, msTotal: 600000 }, 'own', {
      policy: 'ask',
      extendDefaultPct: 25,
    });
    expect(ask.tag).toBe('budget');
    expect(ask.text).toContain('50 steps');
    expect(ask.text).toContain('~1000 tokens');
    expect(ask.text).toContain('~10 min');
    expect(ask.text).toContain('Budget policy: ask');
    expect(ask.text).not.toContain('steps remaining');
    const parent = budgetPolicyNote({ stepsTotal: 20 }, 'parent', {
      policy: 'error',
      extendDefaultPct: 25,
    });
    expect(parent.text).toContain('set by your parent agent');
    expect(parent.text).toContain('hard limit');
  });
});
