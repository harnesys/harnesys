import { describe, expect, test } from 'bun:test';
import { stripDuplicateLeadingHeading } from './feed-markdown';

describe('stripDuplicateLeadingHeading', () => {
  test('removes a leading heading that repeats the entry title', () => {
    expect(
      stripDuplicateLeadingHeading(
        '\n# Daily digest — 2026-12-31\n\n- Open issues: 11\n- Completed: 1',
        'Daily digest — 2026-12-31',
      ),
    ).toBe('- Open issues: 11\n- Completed: 1');
  });

  test('keeps headings that carry different information', () => {
    const text = '## Summary\n\nAll clear';
    expect(stripDuplicateLeadingHeading(text, 'Daily digest')).toBe(text);
  });

  test('keeps body text that is not a heading', () => {
    const text = 'Daily digest — 2026-12-31\n\n- Open issues: 11';
    expect(stripDuplicateLeadingHeading(text, 'Daily digest — 2026-12-31')).toBe(text);
  });
});
