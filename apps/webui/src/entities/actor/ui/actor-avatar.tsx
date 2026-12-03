import type { ActorRef } from '@harnesys/contracts';
import { UserAvatar, type UserAvatarSize } from '@/shared/ui/user-avatar';

export function ActorAvatar({
  actor,
  size = 'md',
  className,
}: {
  actor: ActorRef;
  size?: UserAvatarSize;
  className?: string;
}) {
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
