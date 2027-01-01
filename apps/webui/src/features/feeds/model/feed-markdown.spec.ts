import { describe, expect, test } from 'bun:test';
import {
  cleanFeedMarkdown,
  stripDuplicateLeadingHeading,
  stripMetricListDuplicates,
} from './feed-markdown';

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

describe('stripMetricListDuplicates', () => {
  const metrics = [
    { label: 'Open issues', value: '11' },
    { label: 'Completed (24h)', value: '1' },
  ];

  test('drops list items that repeat metrics', () => {
    expect(
      stripMetricListDuplicates(
        '- Open issues: 11\n- Pending approvals: 0\n- Completed (24h): 1',
        metrics,
      ),
    ).toBe('- Pending approvals: 0');
  });

  test('drops a list made only of metric lines and keeps prose intact', () => {
    expect(stripMetricListDuplicates('- Open issues: 11\n- Completed (24h): 1', metrics)).toBe('');
    expect(stripMetricListDuplicates('Still watching **approvals**.', metrics)).toBe(
      'Still watching **approvals**.',
    );
  });

  test('cleans a digest body end to end', () => {
    expect(
      cleanFeedMarkdown(
        '# Daily digest — 2026-12-31\n\n- Open issues: 11\n- Completed (24h): 1',
        'Daily digest — 2026-12-31',
        metrics,
      ),
    ).toBe('');
  });
});
