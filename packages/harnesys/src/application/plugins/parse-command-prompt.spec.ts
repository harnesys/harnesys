import { describe, expect, test } from 'bun:test';
import { parseCommandPromptMarkdown, stripShellInjections } from './parse-command-prompt.ts';

describe('parseCommandPromptMarkdown', () => {
  test('reads frontmatter description and body', () => {
    const parsed = parseCommandPromptMarkdown(
      '---\nname: review\ndescription: Review the change\n---\n\nReview this diff.\n',
    );
    expect(parsed.name).toBe('review');
    expect(parsed.description).toBe('Review the change');
    expect(parsed.body).toBe('Review this diff.');
  });

  test('strips inline and fenced shell injections', () => {
    const body = [
      '## Context',
      'Diff: !`git diff`',
      'Files: !`git status --short`',
      '```!',
      'echo should not run',
      '```',
      'Summarize the changes.',
    ].join('\n');
    const stripped = stripShellInjections(body);
    expect(stripped).not.toContain('git diff');
    expect(stripped).not.toContain('should not run');
    expect(stripped).toContain('Summarize the changes.');
  });

  test('keeps plain markdown when no frontmatter exists', () => {
    const parsed = parseCommandPromptMarkdown('# Heading\n\nUse `code` here.');
    expect(parsed.description).toBeUndefined();
    expect(parsed.body).toBe('# Heading\n\nUse `code` here.');
  });
});
