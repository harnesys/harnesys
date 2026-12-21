import { describe, expect, test } from 'bun:test';
import {
  AVATAR_ANECDOTE_CLICK_TARGET,
  advanceAvatarAnecdoteClick,
  anecdotePromptForLocale,
  browserAnecdotePrompt,
} from './anecdote';

describe('advanceAvatarAnecdoteClick', () => {
  test('triggers exactly on the tenth click and resets the counter', () => {
    let count = 0;
    for (let click = 1; click < AVATAR_ANECDOTE_CLICK_TARGET; click += 1) {
      const next = advanceAvatarAnecdoteClick(count);
      count = next.count;
      expect(next.triggered).toBe(false);
    }
    expect(count).toBe(AVATAR_ANECDOTE_CLICK_TARGET - 1);
    expect(advanceAvatarAnecdoteClick(count)).toEqual({ count: 0, triggered: true });
  });

  test('starts counting again after a trigger', () => {
    expect(advanceAvatarAnecdoteClick(0)).toEqual({ count: 1, triggered: false });
  });
});

describe('anecdotePromptForLocale', () => {
  test('asks for a witty anecdote in Russian for Russian locales', () => {
    const prompt = anecdotePromptForLocale('ru-RU');
    expect(prompt).toContain('анекдот');
    expect(prompt).toContain('смешной');
  });

  test('falls back to English for other locales', () => {
    const prompt = anecdotePromptForLocale('en-US');
    expect(prompt).toContain('anecdote');
    expect(prompt).toContain('joke');
    expect(prompt).toContain('funny');
  });

  test('wraps the browser prompt in a hidden transcript tag', () => {
    const prompt = browserAnecdotePrompt();
    expect(prompt.startsWith('<hidden-prompt>')).toBe(true);
    expect(prompt.endsWith('</hidden-prompt>')).toBe(true);
  });
});
