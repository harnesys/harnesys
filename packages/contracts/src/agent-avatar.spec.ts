import { describe, expect, test } from 'bun:test';
import {
  AGENT_AVATAR_EMOJIS,
  AGENT_AVATAR_MODES,
  CreateAgentBodySchema,
  UpdateAgentBodySchema,
} from './domains-agents.ts';

describe('agent avatar config validation', () => {
  test('accepts every supported avatar mode and emoji variant', () => {
    for (const avatarMode of AGENT_AVATAR_MODES) {
      for (const avatarEmoji of AGENT_AVATAR_EMOJIS) {
        const created = CreateAgentBodySchema.safeParse({
          name: 'Bot',
          config: { avatarMode, avatarEmoji },
        });
        expect(created.success).toBe(true);
        const updated = UpdateAgentBodySchema.safeParse({
          config: { avatarMode, avatarEmoji },
        });
        expect(updated.success).toBe(true);
      }
    }
  });

  test('rejects unknown avatar modes and emoji variants with config paths', () => {
    const badMode = CreateAgentBodySchema.safeParse({
      name: 'Bot',
      config: { avatarMode: 'gif' },
    });
    expect(badMode.success).toBe(false);
    expect(
      badMode.error?.issues.some((issue) => issue.path.join('.') === 'config.avatarMode'),
    ).toBe(true);
    expect(
      badMode.error?.issues.some((issue) => issue.message.includes('image, emoji, initials')),
    ).toBe(true);

    const badEmoji = UpdateAgentBodySchema.safeParse({
      config: { avatarMode: 'emoji', avatarEmoji: 'dragon' },
    });
    expect(badEmoji.success).toBe(false);
    expect(
      badEmoji.error?.issues.some((issue) => issue.path.join('.') === 'config.avatarEmoji'),
    ).toBe(true);
    expect(
      badEmoji.error?.issues.some((issue) => issue.message.includes('robot, cat, ghost')),
    ).toBe(true);
  });

  test('offers between four and eight distinct live emoji mascots', () => {
    expect(AGENT_AVATAR_EMOJIS.length).toBeGreaterThanOrEqual(4);
    expect(AGENT_AVATAR_EMOJIS.length).toBeLessThanOrEqual(8);
    expect(new Set(AGENT_AVATAR_EMOJIS).size).toBe(AGENT_AVATAR_EMOJIS.length);
  });
});
