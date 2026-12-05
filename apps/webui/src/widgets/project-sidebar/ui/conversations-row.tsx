import type { ThreadMemberRef } from '@harnesys/studio-shared';
import { BellOffIcon, HashIcon } from 'lucide-react';
import { useSessionStore } from '@/entities/session';
import { otherPersonOf, type Thread, threadMembersOfKind, viewerMutedIn } from '@/entities/thread';
import { useThreadWaiting } from '@/features/desk';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { useStudioNavigation } from '@/shared/config/navigation';
import { entityColorTintClass, entityColorTintStyle } from '@/shared/lib/entity-colors';
import { setEntityRefDrag } from '@/shared/lib/entity-ref-drag';
import { threadTime } from '@/shared/lib/format-clock';
import { cn } from '@/shared/lib/utils';
import { IconRef } from '@/shared/ui/icon';
import { UserAvatar } from '@/shared/ui/user-avatar';
import { RowActivityTrailing, threadActivity, threadStatusDot } from '../model/row-status';
import { openThreadRecord } from '../model/thread-actions';
import { ThreadCardRow } from './thread-card-row';
import { ThreadKindIcon } from './thread-kind-icon';

export interface ConversationDepartment {
  id: string;
  name: string;
}

interface ConversationRowProps {
  thread: Thread;
  viewerActorId: string | null;
  selected: boolean;
  onSelectDone: () => void;
  departments: readonly ConversationDepartment[];
  statusMode?: 'dot' | 'inline';
  dimmedAvatar?: boolean;
}

export function ConversationRow({
  thread,
  viewerActorId,
  selected,
  onSelectDone,
  departments,
  statusMode = 'dot',
  dimmedAvatar = false,
}: ConversationRowProps) {
  const { openThread } = useStudioNavigation();
  const timeZone = useOrgTimeZone();
  const running = useSessionStore((state) => Boolean(state.activeRuns[thread.id]));
  const waiting = useThreadWaiting(thread.id);
  const muted = viewerMutedIn(thread);
  const unread = thread.unread && !muted;
  const inlineTrailing =
    statusMode === 'inline' ? (
      <RowActivityTrailing
        activity={threadActivity(thread, running, waiting)}
        dotClassName="size-1.5"
      />
    ) : null;
  const metaRight =
    muted || inlineTrailing ? (
      <span className="flex shrink-0 items-center gap-1.5">
        {muted ? (
          <BellOffIcon className="size-3 shrink-0 text-muted-foreground" aria-label="Muted" />
        ) : null}
        {inlineTrailing}
      </span>
    ) : null;
  const member = leadingMemberOf(thread, viewerActorId);
  const title =
    thread.kind === 'direct' ? (member?.actor.displayName ?? thread.title) : thread.title;
  const open = () => {
    if (!thread.orgId) {
      return;
    }
    openThreadRecord(thread, thread.orgId);
    openThread(thread.orgId, thread.id);
    onSelectDone();
  };
  const tags =
    departments.length > 0 ? (
      <span
        className="flex shrink-0 items-center gap-0.5"
        title={departments.map((department) => department.name).join(', ')}
      >
        {departments.slice(0, 2).map((department) => (
          <span
            key={department.id}
            className="max-w-16 truncate rounded-full border px-1.5 text-[10px] text-muted-foreground leading-4"
          >
            {department.name}
          </span>
        ))}
      </span>
    ) : null;
  return (
    <ThreadCardRow
      testId={`conversation-${thread.id}`}
      selected={selected}
      strong={unread || selected}
      leading={
        <span className="relative inline-flex shrink-0">
          <span className={cn('inline-flex', dimmedAvatar && 'opacity-60')}>
            <ConversationLeading thread={thread} member={member} title={title} />
          </span>
          {unread ? (
            <span
              title="Unread messages"
              className="absolute -right-0.5 -bottom-0.5 size-2 rounded-full bg-live ring-2 ring-sidebar"
            >
              <span className="sr-only">Unread messages</span>
            </span>
          ) : null}
        </span>
      }
      title={title}
      meta={threadTime(thread.updatedAt, timeZone)}
      pinned={thread.pinned}
      dot={statusMode === 'dot' ? threadStatusDot(thread, running, waiting) : null}
      metaRight={metaRight}
      tags={tags}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = 'copy';
        setEntityRefDrag(event.dataTransfer, {
          kind: 'thread',
          id: thread.id,
          name: thread.title,
        });
      }}
      onClick={open}
    />
  );
}

function leadingMemberOf(thread: Thread, viewerActorId: string | null): ThreadMemberRef | null {
  if (thread.kind === 'direct') {
    return otherPersonOf(thread, viewerActorId);
  }
  return (
    threadMembersOfKind(thread, 'agent')[0] ??
    thread.members.find((item) => item.actor.id !== viewerActorId) ??
    thread.members[0] ??
    null
  );
}

interface ConversationLeadingProps {
  thread: Thread;
  member: ThreadMemberRef | null;
  title: string;
}

function ConversationLeading({ thread, member, title }: ConversationLeadingProps) {
  if (thread.kind === 'group') {
    return (
      <span
        className={cn(
          'relative inline-flex size-7 shrink-0 items-center justify-center rounded-lg',
          entityColorTintClass(thread.color ?? null),
        )}
        style={entityColorTintStyle(thread.color ?? null)}
      >
        {thread.icon ? (
          <IconRef icon={thread.icon} className="size-4" />
        ) : (
          <HashIcon className="size-4" aria-hidden />
        )}
      </span>
    );
  }
  if (member) {
    return (
      <UserAvatar
        name={member.actor.displayName}
        seed={member.actor.id}
        src={member.actor.avatar}
        color={member.actor.color}
        className="size-7 rounded-lg text-[11px]"
        title={title}
      />
    );
  }
  return (
    <span className="flex size-7 shrink-0 items-center justify-center text-muted-foreground">
      <ThreadKindIcon
        kind={thread.kind}
        className="size-4"
        icon={thread.icon}
        color={thread.color}
      />
    </span>
  );
}
