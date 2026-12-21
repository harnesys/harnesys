import { describe, expect, test } from 'bun:test';
import {
  AGENT_AVATAR_EMOJIS,
  configuredAgentAvatarEmoji,
  configuredAgentAvatarMode,
  parseAgentAvatarEmoji,
  parseAgentAvatarMode,
  resolvedAgentAvatarMode,
} from './agent';

describe('agent avatar mode', () => {
  test('keeps an explicit mode and infers legacy image/initials', () => {
    expect(
      configuredAgentAvatarMode({ avatar: 'data:image/webp;base64,AAA', avatarMode: 'emoji' }),
    ).toBe('emoji');
    expect(configuredAgentAvatarMode({ avatar: 'data:image/webp;base64,AAA' })).toBe('image');
    expect(configuredAgentAvatarMode({ avatar: null })).toBe('initials');
    expect(
      configuredAgentAvatarMode({ avatar: 'data:image/webp;base64,AAA', avatarMode: 'nope' }),
    ).toBe('image');
  });

  test('falls back to initials when image style has no uploaded picture', () => {
    expect(resolvedAgentAvatarMode({ avatar: null, avatarMode: 'image' })).toBe('initials');
    expect(
      resolvedAgentAvatarMode({ avatar: 'data:image/png;base64,AAA', avatarMode: 'image' }),
    ).toBe('image');
    expect(resolvedAgentAvatarMode({ avatar: null, avatarMode: 'emoji' })).toBe('emoji');
    expect(
      resolvedAgentAvatarMode({ avatar: 'data:image/png;base64,AAA', avatarMode: 'initials' }),
    ).toBe('initials');
  });

  test('parses only supported modes and emoji variants', () => {
    expect(parseAgentAvatarMode('emoji')).toBe('emoji');
    expect(parseAgentAvatarMode('gif')).toBeNull();
    expect(parseAgentAvatarEmoji('owl')).toBe('owl');
    expect(parseAgentAvatarEmoji('dragon')).toBeNull();
  });

  test('defaults the live emoji variant to the first supported mascot', () => {
    expect(configuredAgentAvatarEmoji(null)).toBe(AGENT_AVATAR_EMOJIS[0]);
    expect(configuredAgentAvatarEmoji('dragon')).toBe(AGENT_AVATAR_EMOJIS[0]);
    expect(configuredAgentAvatarEmoji('fox')).toBe('fox');
  });
});
