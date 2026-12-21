import { describe, expect, test } from 'bun:test';
import { hiddenPromptBlock } from '@harnesys/studio-shared';
import { splitDirectiveTags } from './directive-tag';

describe('splitDirectiveTags', () => {
  test('marks a hidden-prompt-only message as hidden and leaves no text', () => {
    expect(splitDirectiveTags(hiddenPromptBlock('Tell me a joke'))).toEqual({
      text: '',
      badges: [],
      hidden: true,
    });
  });

  test('strips hidden prompts while keeping visible text', () => {
    const result = splitDirectiveTags(`${hiddenPromptBlock('hidden')}\nHello there`);
    expect(result.hidden).toBe(false);
    expect(result.text).toBe('Hello there');
  });

  test('keeps parsing directive badges for regular messages', () => {
    const result = splitDirectiveTags(
      '<requested-skills names="review">\nLoad skills\n</requested-skills>\nReview this',
    );
    expect(result.hidden).toBe(false);
    expect(result.text).toBe('Review this');
    expect(result.badges).toEqual([{ kind: 'skill', name: 'review' }]);
  });
});
