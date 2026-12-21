import { describe, expect, test } from 'bun:test';
import { formatModeDirective } from './mode-directive.ts';

describe('formatModeDirective', () => {
  test('renders the mode as a tagged XML user block', () => {
    expect(
      formatModeDirective({
        id: 'plan',
        name: 'Plan mode',
        instructions: 'Think before writing.',
      }),
    ).toBe(
      '<mode id="plan" name="Plan mode">\n<instructions>\nThink before writing.\n</instructions>\n</mode>',
    );
  });

  test('escapes XML in attributes and instructions', () => {
    expect(
      formatModeDirective({
        id: 'review',
        name: 'A & B "review"',
        instructions: 'Use <tag> & "quotes".',
      }),
    ).toBe(
      '<mode id="review" name="A &amp; B &quot;review&quot;">\n<instructions>\nUse &lt;tag&gt; &amp; &quot;quotes&quot;.\n</instructions>\n</mode>',
    );
  });

  test('returns empty text when there is no mode or no instructions', () => {
    expect(formatModeDirective(undefined)).toBe('');
    expect(formatModeDirective({ id: 'plan', name: 'Plan', instructions: '   ' })).toBe('');
  });
});
