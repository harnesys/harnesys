import type { ReactNode } from 'react';
import { entityColorTintStyle } from '@/shared/lib/entity-colors';
import { cn } from '@/shared/lib/utils';
import {
  type Agent,
  type AgentAvatarEmoji,
  type AgentAvatarMode,
  type AgentStatus,
  configuredAgentAvatarEmoji,
  resolvedAgentAvatarMode,
} from '../model/agent';
import { agentColorTintClass } from '../model/agent-colors';
import { AgentLiveEmoji } from './agent-live-emoji';

const AVATAR_SIZES = {
  xs: 'size-3.5 text-[8px] leading-none',
  sm: 'size-4 text-[8px] leading-none',
  md: 'size-6 text-xs',
  lg: 'size-10 text-sm',
} as const;

export type AgentAvatarSize = keyof typeof AVATAR_SIZES;

interface AgentAvatarProps {
  initials: string;
  color: string | null;
  src?: string | null;
  mode?: AgentAvatarMode | null;
  emoji?: AgentAvatarEmoji | null;
  state?: AgentStatus;
  animated?: boolean;
  title?: string;
  size?: AgentAvatarSize;
  className?: string;
}

export function AgentAvatar({
  initials,
  color,
  src,
  mode,
  emoji,
  state = 'idle',
  animated = false,
  title,
  size = 'sm',
  className,
}: AgentAvatarProps) {
  const resolved = resolvedAgentAvatarMode({ avatar: src, avatarMode: mode });
  const emojiVariant = resolved === 'emoji' ? configuredAgentAvatarEmoji(emoji) : undefined;
  let content: ReactNode;
  if (resolved === 'emoji') {
    content = <AgentLiveEmoji variant={emojiVariant} state={state} animated={animated} />;
  } else if (resolved === 'image' && src) {
    content = <img src={src} alt={title ?? initials} className="size-full object-cover" />;
  } else {
    content = initials.slice(0, 2);
  }
  return (
    <span
      title={title}
      data-avatar-mode={resolved}
      data-avatar-emoji={emojiVariant}
      className={cn(
        'flex shrink-0 items-center justify-center overflow-hidden rounded-full font-medium',
        AVATAR_SIZES[size],
        agentColorTintClass(color),
        className,
      )}
      style={entityColorTintStyle(color)}
    >
      {content}
    </span>
  );
}

export function AgentRecordAvatar({
  agent,
  title,
  size,
  state = 'idle',
  animated = false,
  className,
}: {
  agent: Agent;
  title?: string;
  size?: AgentAvatarSize;
  state?: AgentStatus;
  animated?: boolean;
  className?: string;
}) {
  return (
    <AgentAvatar
      initials={agent.initials}
      color={agent.color}
      src={agent.avatar}
      mode={agent.avatarMode}
      emoji={agent.avatarEmoji}
      state={state}
      animated={animated}
      title={title}
      size={size}
      className={className}
    />
  );
}
