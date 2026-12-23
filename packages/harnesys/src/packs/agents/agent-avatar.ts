import {
  AGENT_AVATAR_EMOJIS,
  AGENT_AVATAR_MODES,
  type AgentAvatarEmoji,
  AgentAvatarEmojiSchema,
  type AgentAvatarMode,
  AgentAvatarModeSchema,
  normalizeAgentAvatarEmoji,
} from '@harnesys/contracts';

export function parseAgentAvatarMode(raw: unknown): {
  avatarMode?: AgentAvatarMode;
  error?: string;
} {
  if (raw === undefined || raw === null) {
    return {};
  }
  if (typeof raw !== 'string') {
    return { error: `avatarMode must be one of: ${AGENT_AVATAR_MODES.join(', ')}` };
  }
  const parsed = AgentAvatarModeSchema.safeParse(raw.trim().toLowerCase());
  if (!parsed.success) {
    return { error: `avatarMode must be one of: ${AGENT_AVATAR_MODES.join(', ')}` };
  }
  return { avatarMode: parsed.data };
}

export function parseAgentAvatarEmoji(raw: unknown): {
  avatarEmoji?: AgentAvatarEmoji;
  error?: string;
} {
  if (raw === undefined || raw === null) {
    return {};
  }
  if (typeof raw !== 'string') {
    return { error: `avatarEmoji must be one of: ${AGENT_AVATAR_EMOJIS.join(', ')}` };
  }
  const parsed = AgentAvatarEmojiSchema.safeParse(
    normalizeAgentAvatarEmoji(raw.trim().toLowerCase()),
  );
  if (!parsed.success) {
    return { error: `avatarEmoji must be one of: ${AGENT_AVATAR_EMOJIS.join(', ')}` };
  }
  return { avatarEmoji: parsed.data };
}
