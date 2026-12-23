import { describe, expect, test } from 'bun:test';
import { parseAgentAvatarEmoji, parseAgentAvatarMode } from './agent-avatar.ts';

describe('parseAgentAvatarMode', () => {
  test('accepts supported modes case-insensitively', () => {
    expect(parseAgentAvatarMode('image')).toEqual({ avatarMode: 'image' });
    expect(parseAgentAvatarMode('  Emoji ')).toEqual({ avatarMode: 'emoji' });
    expect(parseAgentAvatarMode('INITIALS')).toEqual({ avatarMode: 'initials' });
  });

  test('omitted or null mode is fine', () => {
    expect(parseAgentAvatarMode(undefined)).toEqual({});
    expect(parseAgentAvatarMode(null)).toEqual({});
  });

  test('rejects unsupported or non-string values with the exact palette', () => {
    const bad = parseAgentAvatarMode('gif');
    expect(bad.avatarMode).toBeUndefined();
    expect(bad.error).toBe('avatarMode must be one of: image, emoji, initials');
    expect(parseAgentAvatarMode(1).error).toBe('avatarMode must be one of: image, emoji, initials');
  });
});

describe('parseAgentAvatarEmoji', () => {
  test('accepts every supported mascot', () => {
    for (const variant of [
      'robot',
      'cat',
      'ghost',
      'alien',
      'blob',
      'owl',
      'jelly',
      'fox',
    ] as const) {
      expect(parseAgentAvatarEmoji(variant)).toEqual({ avatarEmoji: variant });
    }
  });

  test('rejects unknown mascots and non-strings', () => {
    expect(parseAgentAvatarEmoji('dragon')).toEqual({
      error: 'avatarEmoji must be one of: robot, cat, ghost, alien, blob, owl, jelly, fox',
    });
    expect(parseAgentAvatarEmoji(42).error).toBeDefined();
    expect(parseAgentAvatarEmoji(null)).toEqual({});
  });
});
