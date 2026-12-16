import { describe, expect, test } from 'bun:test';
import {
  buildCommitPrompt,
  COMMIT_DIFF_BUDGET_CHARS,
  cleanCommitMessage,
  compressCommitDiff,
} from './commit-message-prompt.ts';

describe('buildCommitPrompt', () => {
  test('keeps the full file list while capping the diff budget', () => {
    const huge = `+${'x'.repeat(5000)}`;
    const { prompt } = buildCommitPrompt({
      files: [
        { path: 'src/a.ts', status: 'modified' },
        { path: 'src/b.ts', status: 'modified' },
      ],
      diff: [huge, huge, huge, huge, huge].join('\n'),
      instructions: '',
      recentMessages: [],
    });
    expect(prompt).toContain('src/a.ts');
    expect(prompt).toContain('src/b.ts');
    const diffPart = prompt.slice(prompt.indexOf('Here are the changes in this commit:'));
    expect(diffPart.length).toBeLessThan(COMMIT_DIFF_BUDGET_CHARS + 200);
    expect(diffPart).toContain('truncated');
  });

  test('includes user instructions and recent commit style examples', () => {
    const { prompt } = buildCommitPrompt({
      files: [{ path: 'src/a.ts', status: 'modified' }],
      diff: '+x',
      instructions: 'Conventional Commits.',
      recentMessages: ['feat: add vcs settings', 'fix: guard empty diff'],
    });
    expect(prompt.indexOf('Conventional Commits.')).toBeLessThan(prompt.indexOf('Changed files'));
    expect(prompt).toContain('feat: add vcs settings');
    expect(prompt).toContain('fix: guard empty diff');
  });
});

describe('compressCommitDiff', () => {
  test('returns short diffs unchanged', () => {
    expect(compressCommitDiff('+x', 100)).toBe('+x');
  });

  test('truncates long lines and caps the budget', () => {
    const huge = `+${'y'.repeat(1000)}`;
    const result = compressCommitDiff([huge, huge].join('\n'), 300);
    expect(result.length).toBeLessThanOrEqual(300);
    expect(result).toContain('truncated');
  });
});

describe('cleanCommitMessage', () => {
  test('strips code fences and surrounding quotes', () => {
    expect(cleanCommitMessage('```\nfeat: add vcs settings\n```')).toBe('feat: add vcs settings');
    expect(cleanCommitMessage('"fix: guard empty diff"')).toBe('fix: guard empty diff');
  });

  test('strips markdown emphasis and labels', () => {
    expect(cleanCommitMessage('**feat: add vcs settings**')).toBe('feat: add vcs settings');
    expect(cleanCommitMessage('Commit message: `fix: guard empty diff`')).toBe(
      'fix: guard empty diff',
    );
  });

  test('caps the message at the commit field limit', () => {
    expect(cleanCommitMessage('a'.repeat(3000)).length).toBe(2000);
  });
});
