import type { SessionEvent } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { AgentAvatar, AgentRecordAvatar, initialsFromName, useAgentStore } from '@/entities/agent';
import { type Thread, useThreadStore } from '@/entities/thread';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { myActorQuery } from '@/shared/api';
import { getActiveOrgId } from '@/shared/api/active-org';
import { useUserColor } from '@/shared/api/members';
import { currentUserQuery } from '@/shared/api/sessions';
import { formatDayTime } from '@/shared/lib/format-clock';
import { UserAvatar } from '@/shared/ui/user-avatar';

interface AuthorView {
  name: string;
  kind: 'user' | 'agent' | null;
  isMine: boolean;
  actorId: string | null;
  seed: string;
  avatar: string | null;
  color: string | null;
}

export function AuthorLabel({ event, threadId }: { event: SessionEvent; threadId?: string }) {
  const thread = useThreadStore((state) => (threadId ? state.byId(threadId) : undefined));
  const orgId = getActiveOrgId() ?? '';
  const timeZone = useOrgTimeZone();
  const myActor = useQuery({ ...myActorQuery(orgId), enabled: Boolean(orgId) });
  const currentUser = useQuery(currentUserQuery());
  const authorUserId = event.author?.provider === 'app' ? event.author.providerUserId : null;
  const authorColor = useUserColor(authorUserId);
  const view = authorViewOf(
    event,
    thread,
    myActor.data?.id ?? null,
    currentUser.data?.userId ?? null,
  );
  if (!view) {
    return <span className="text-[11px] text-muted-foreground">Team member</span>;
  }
  return (
    <div className="mb-1 flex items-center gap-1.5">
      <span className="font-medium text-muted-foreground text-xs">
        {view.isMine ? 'You' : view.name}
      </span>
      {event.at !== undefined ? (
        <span className="text-[11px] text-muted-foreground/70 tabular-nums">
          {formatDayTime(event.at, timeZone)}
        </span>
      ) : null}
      {view.kind === 'agent' && view.actorId ? (
        <AgentAuthorAvatar actorId={view.actorId} name={view.name} />
      ) : (
        <UserAvatar
          name={view.name}
          seed={view.seed}
          src={view.avatar}
          color={view.color ?? authorColor}
          title={view.name}
          size="sm"
          className="size-5 text-[9px]"
        />
      )}
    </div>
  );
}

function authorViewOf(
  event: SessionEvent,
  thread: Thread | undefined,
  myActorId: string | null,
  currentUserId: string | null,
): AuthorView | null {
  const authorUserId = event.author?.provider === 'app' ? event.author.providerUserId : null;
  if (!thread) {
    if (!event.author) {
      return null;
    }
    return {
      name: event.author.displayName,
      kind: 'user',
      isMine: Boolean(authorUserId && authorUserId === currentUserId),
      actorId: null,
      seed: event.author.providerUserId,
      avatar: null,
      color: null,
    };
  }
  const actorId = event.author?.actorId ?? null;
  const member = actorId
    ? (thread.members.find((item) => item.actor.id === actorId) ?? null)
    : null;
  const legacyAppAuthor = Boolean(
    !member && event.author && !actorId && event.author.provider === 'app',
  );
  if ((!member && !event.author) || legacyAppAuthor) {
    return isOptimisticEvent(event) ? null : teamMemberView();
  }
  return {
    name: member?.actor.displayName ?? event.author?.displayName ?? 'Team member',
    kind: member?.actor.kind ?? (event.author ? 'user' : null),
    isMine: isMineEvent(actorId, authorUserId, myActorId, currentUserId),
    actorId: member?.agentId ?? member?.actor.id ?? null,
    seed: member?.actor.id ?? event.author?.providerUserId ?? 'team',
    avatar: member?.actor.avatar ?? null,
    color: member?.actor.color ?? null,
  };
}

function isMineEvent(
  actorId: string | null,
  authorUserId: string | null,
  myActorId: string | null,
  currentUserId: string | null,
): boolean {
  if (actorId) {
    return myActorId === actorId;
  }
  return Boolean(authorUserId && authorUserId === currentUserId);
}

function isOptimisticEvent(event: SessionEvent): boolean {
  const clientEventId = 'clientEventId' in event ? event.clientEventId : undefined;
  return event.threadSeq === undefined && Boolean(clientEventId);
}

function teamMemberView(): AuthorView {
  return {
    name: 'Team member',
    kind: null,
    isMine: false,
    actorId: null,
    seed: 'team',
    avatar: null,
    color: null,
  };
}

function AgentAuthorAvatar({ actorId, name }: { actorId: string; name: string }) {
  const agent = useAgentStore((state) => state.byId(actorId));
  if (agent) {
    return <AgentRecordAvatar agent={agent} size="sm" title={name} className="size-5 text-[9px]" />;
  }
  return (
    <AgentAvatar
      initials={initialsFromName(name)}
      color={null}
      title={name}
      size="sm"
      className="size-5 text-[9px]"
    />
  );
}
