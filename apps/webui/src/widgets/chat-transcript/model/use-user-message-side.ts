import type { SessionEvent } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { useThreadStore } from '@/entities/thread';
import { myActorQuery } from '@/shared/api';
import { getActiveOrgId } from '@/shared/api/active-org';
import { currentUserQuery } from '@/shared/api/sessions';

export type MessageSide = 'start' | 'end';

export function useUserMessageSide(event: SessionEvent, threadId?: string): MessageSide {
  const thread = useThreadStore((state) => (threadId ? state.byId(threadId) : undefined));
  const orgId = getActiveOrgId() ?? '';
  const myActor = useQuery({ ...myActorQuery(orgId), enabled: Boolean(orgId) });
  const currentUser = useQuery(currentUserQuery());
  const multiActor = thread?.kind === 'group' || thread?.kind === 'direct';
  const authorActorId = event.author?.actorId;
  const authorUserId = event.author?.providerUserId;
  const mine = authorActorId
    ? myActor.data?.id === authorActorId
    : !authorUserId || !currentUser.data?.userId || authorUserId === currentUser.data.userId;
  return multiActor && !mine ? 'start' : 'end';
}
