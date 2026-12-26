import { describe, expect, test } from 'bun:test';
import { budgetNote, cwdNote } from './llm-notes.ts';

describe('cwdNote', () => {
  test('names the cwd and tells the model not to prefix with cd', () => {
    const note = cwdNote('/srv/project');
    expect(note.tag).toBe('cwd');
    expect(note.text).toContain('Current working directory: /srv/project');
    expect(note.text).toContain('shell, terminal and file tools already run here');
    expect(note.text).toContain('do not prefix them with `cd /srv/project`');
  });
});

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
});
