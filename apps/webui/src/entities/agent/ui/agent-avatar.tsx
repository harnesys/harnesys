import { memo, type ReactNode } from 'react';
import { useOrgId } from '@/shared/config/location';
import { entityColorTintStyle } from '@/shared/lib/entity-colors';
import { cn } from '@/shared/lib/utils';
import { ContentGuardShield } from '@/shared/ui/content-guard-shield';
import {
  type Agent,
  type AgentAvatarEmoji,
  type AgentAvatarMode,
  type AgentStatus,
  configuredAgentAvatarEmoji,
  findAgentForAvatar,
  initialsFromName,
  resolvedAgentAvatarMode,
} from '../model/agent';
import { useAgentStore } from '../model/agent.store';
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
  agentId?: string | null;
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
  testId?: string;
}

export const AgentAvatar = memo(function AgentAvatar({
  agentId,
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
  testId,
}: AgentAvatarProps) {
  const orgId = useOrgId();
  const resolved = resolvedAgentAvatarMode({ avatar: src, avatarMode: mode });
  const mascot = resolved === 'emoji';
  const emojiVariant = mascot ? configuredAgentAvatarEmoji(emoji) : undefined;
  let content: ReactNode;
  if (mascot) {
    content = (
      <AgentLiveEmoji variant={emojiVariant} state={state} color={color} animated={animated} />
    );
  } else if (resolved === 'image' && src) {
    content = <img src={src} alt={title ?? initials} className="size-full object-cover" />;
  } else {
    content = initials.slice(0, 2);
  }
  return (
    <span
      title={title}
      data-testid={testId}
      data-avatar-mode={resolved}
      data-avatar-emoji={emojiVariant}
      className={cn(
        'relative flex shrink-0 items-center justify-center rounded-full font-medium',
        AVATAR_SIZES[size],
        mascot ? undefined : agentColorTintClass(color),
        className,
      )}
      style={mascot ? undefined : entityColorTintStyle(color)}
    >
      <span className="flex size-full items-center justify-center overflow-hidden rounded-[inherit]">
        {content}
      </span>
      {agentId ? (
        <ContentGuardShield
          orgId={orgId}
          target={{ kind: 'agent', agentId }}
          className="absolute -right-1 -bottom-1"
          iconClassName={size === 'xs' || size === 'sm' ? 'size-2' : 'size-2.5'}
        />
      ) : null}
    </span>
  );
});

export function AgentRecordAvatar({
  agent,
  title,
  size,
  state = 'idle',
  animated = false,
  className,
  testId,
}: {
  agent: Agent;
  title?: string;
  size?: AgentAvatarSize;
  state?: AgentStatus;
  animated?: boolean;
  className?: string;
  testId?: string;
}) {
  return (
    <AgentAvatar
      agentId={agent.id}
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
      testId={testId}
    />
  );
}

export interface AgentRefAvatarProps {
  agentId?: string | null;
  name: string;
  color?: string | null;
  avatar?: string | null;
  /** Fallback mode/emoji when the full agent record is not loaded yet. */
  mode?: AgentAvatarMode | null;
  emoji?: AgentAvatarEmoji | null;
  title?: string;
  size?: AgentAvatarSize;
  state?: AgentStatus;
  animated?: boolean;
  className?: string;
  testId?: string;
}

/**
 * Single entry point for agent avatars rendered from an actor ref or lookup
 * data. Resolves the full agent record from the store when available so the
 * chosen image/mascot/initials mode is always used; otherwise falls back to a
 * neutral initials or image avatar with the same color.
 */
export function AgentRefAvatar({
  agentId,
  name,
  color,
  avatar,
  mode,
  emoji,
  title,
  size,
  state = 'idle',
  animated = false,
  className,
  testId,
}: AgentRefAvatarProps) {
  const agent = useAgentStore((state) =>
    findAgentForAvatar(state.items, { agentId, name, color, avatar }),
  );
  if (agent) {
    return (
      <AgentRecordAvatar
        agent={agent}
        title={title ?? name}
        size={size}
        state={state}
        animated={animated}
        className={className}
        testId={testId}
      />
    );
  }
  return (
    <AgentAvatar
      agentId={agentId}
      initials={initialsFromName(name)}
      color={color ?? null}
      src={avatar ?? null}
      mode={mode ?? null}
      emoji={emoji ?? null}
      state={state}
      animated={animated}
      title={title ?? name}
      size={size}
      className={className}
      testId={testId}
    />
  );
}
