import { describe, expect, test } from 'bun:test';
import {
  buildEnhancePrompt,
  cleanEnhancedPrompt,
  PROMPT_ENHANCER_OUTPUT_MAX,
} from './prompt-enhancer-prompt.ts';

describe('buildEnhancePrompt', () => {
  test('includes user instructions before the raw message', () => {
    const { system, prompt } = buildEnhancePrompt({
      text: '  so um fix the login bug and add tests  ',
      instructions: 'Use bullet points.',
    });
    expect(system).toContain('Return only the improved prompt');
    expect(prompt.indexOf('Use bullet points.')).toBeLessThan(prompt.indexOf('<raw_message>'));
    expect(prompt).toContain('fix the login bug and add tests');
    expect(prompt).not.toContain('  so um');
  });

  test('omits empty instructions', () => {
    const { prompt } = buildEnhancePrompt({ text: 'hello', instructions: '   ' });
    expect(prompt).not.toContain('prompt_enhancer_instructions');
    expect(prompt).toContain('<raw_message>\nhello\n</raw_message>');
  });
});

describe('cleanEnhancedPrompt', () => {
  test('strips code fences, labels, and surrounding quotes but keeps markdown structure', () => {
    expect(cleanEnhancedPrompt('```markdown\n## Plan\n- first step\n- second step\n```')).toBe(
      '## Plan\n- first step\n- second step',
    );
    expect(cleanEnhancedPrompt('Improved prompt: "Fix the bug."')).toBe('Fix the bug.');
  });

  test('caps the output length', () => {
    expect(cleanEnhancedPrompt('a'.repeat(30000)).length).toBe(PROMPT_ENHANCER_OUTPUT_MAX);
  });
});
