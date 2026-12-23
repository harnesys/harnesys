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
      'cyclops',
      'visor',
      'cat',
      'orbit',
      'capsule',
      'sleepy',
      'target',
      'bunny',
    ] as const) {
      expect(parseAgentAvatarEmoji(variant)).toEqual({ avatarEmoji: variant });
    }
  });

  test('maps legacy mascot ids onto the redesigned roster', () => {
    expect(parseAgentAvatarEmoji('robot')).toEqual({ avatarEmoji: 'cyclops' });
    expect(parseAgentAvatarEmoji(' ALIEN ')).toEqual({ avatarEmoji: 'orbit' });
    expect(parseAgentAvatarEmoji('ghost')).toEqual({ avatarEmoji: 'sleepy' });
    expect(parseAgentAvatarEmoji(' FOX ')).toEqual({ avatarEmoji: 'bunny' });
  });

  test('rejects unknown mascots and non-strings', () => {
    expect(parseAgentAvatarEmoji('dragon')).toEqual({
      error:
        'avatarEmoji must be one of: cyclops, visor, cat, orbit, capsule, sleepy, target, bunny',
    });
    expect(parseAgentAvatarEmoji(42).error).toBeDefined();
    expect(parseAgentAvatarEmoji(null)).toEqual({});
  });
});
