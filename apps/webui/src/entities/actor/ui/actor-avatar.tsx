import type { ActorRef } from '@harnesys/contracts';
import { AgentRefAvatar } from '@/entities/agent';
import { UserAvatar, type UserAvatarSize } from '@/shared/ui/user-avatar';

type ActorAvatarInput = ActorRef & { agentId?: string | null };

export function ActorAvatar({
  actor,
  size = 'md',
  className,
}: {
  actor: ActorAvatarInput;
  size?: UserAvatarSize;
  className?: string;
}) {
  if (actor.kind === 'agent') {
    return (
      <AgentRefAvatar
        agentId={actor.agentId ?? actor.id}
        name={actor.displayName}
        color={actor.color}
        avatar={actor.avatar}
        title={actor.displayName}
        size={size}
        className={className}
      />
    );
  }
  return (
    <UserAvatar
      name={actor.displayName}
      seed={actor.id}
      src={actor.avatar}
      color={actor.color}
      title={actor.displayName}
      size={size}
      className={className}
    />
  );
}
