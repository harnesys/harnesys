import { describe, expect, test } from 'bun:test';
import {
  HIDDEN_PROMPT_TAG,
  hiddenPromptBlock,
  isHiddenPromptOnly,
  stripHiddenPrompts,
} from './hidden-prompt.ts';

describe('hidden prompt blocks', () => {
  test('wraps a prompt in the hidden tag and removes it from visible text', () => {
    const raw = hiddenPromptBlock('Tell me a joke');
    expect(raw).toBe(`<${HIDDEN_PROMPT_TAG}>Tell me a joke</${HIDDEN_PROMPT_TAG}>`);
    expect(stripHiddenPrompts(raw)).toBe('');
    expect(isHiddenPromptOnly(raw)).toBe(true);
  });

  test('keeps visible text around a hidden prompt', () => {
    const raw = `${hiddenPromptBlock('hidden')}\nVisible text`;
    expect(stripHiddenPrompts(raw)).toBe('Visible text');
    expect(isHiddenPromptOnly(raw)).toBe(false);
  });

  test('does not flag plain text as hidden', () => {
    expect(isHiddenPromptOnly('hello')).toBe(false);
  });
});
