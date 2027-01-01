import { describe, expect, test } from 'bun:test';
import { formatDigestFieldValue, humanizeEventType, humanizeToken } from './feed-format';

describe('feed formatting', () => {
  test('humanizes event types and tokens', () => {
    expect(humanizeEventType('workflow.run_settled')).toBe('Workflow run settled');
    expect(humanizeEventType('digest.daily')).toBe('Daily digest');
    expect(humanizeToken('no_reply')).toBe('No reply');
  });

  test('formats digest field values for people', () => {
    expect(formatDigestFieldValue('no_reply · 3', 'issues')).toBe('No reply · P3');
    expect(formatDigestFieldValue('workflow.run_settled · System', 'failed')).toBe(
      'Workflow run settled · System',
    );
    expect(formatDigestFieldValue('tool · agent-7', 'approvals')).toBe('tool · agent-7');
  });
});
