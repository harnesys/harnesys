import type { ThreadMemberRef } from '@harnesys/studio-shared';
import { ArchiveIcon, ArchiveRestoreIcon, BellOffIcon, HashIcon, Trash2Icon } from 'lucide-react';
import { AgentAvatar, AgentRecordAvatar, initialsFromName, useAgentStore } from '@/entities/agent';
import { useSessionStore } from '@/entities/session';
import { otherPersonOf, type Thread, threadMembersOfKind, viewerMutedIn } from '@/entities/thread';
import { useThreadWaiting } from '@/features/desk';
import { useThreadArchiveAction } from '@/features/manage-thread-members';
import { canDeleteThread, useThreadDeleteAction } from '@/features/switch-thread';
import { useStudioNavigation } from '@/shared/config/navigation';
import { entityColorTintClass, entityColorTintStyle } from '@/shared/lib/entity-colors';
import { setEntityRefDrag } from '@/shared/lib/entity-ref-drag';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { cn } from '@/shared/lib/utils';
import { IconRef } from '@/shared/ui/icon';
import { UserAvatar } from '@/shared/ui/user-avatar';
import { threadAgentId } from '../model/all-threads-view';
import { RowActivityTrailing, threadActivity } from '../model/row-status';
import { openThreadRecord } from '../model/thread-actions';
import { SidebarCardAction } from './sidebar-card-action';
import { SidebarCardRow } from './sidebar-card-row';
import { ThreadKindIcon } from './thread-kind-icon';

export interface ConversationDepartment {
  id: string;
  name: string;
}

export interface ConversationRowOptions {
  dimmedAvatar?: boolean;
  showAgentName?: boolean;
}

interface ConversationRowProps {
  thread: Thread;
  viewerActorId: string | null;
  selected: boolean;
  onSelectDone: () => void;
  departments: readonly ConversationDepartment[];
  dimmedAvatar?: boolean;
  showAgentName?: boolean;
}

export function ConversationRow({
  thread,
  viewerActorId,
  selected,
  onSelectDone,
  departments,
  dimmedAvatar = false,
  showAgentName = false,
}: ConversationRowProps) {
  const { openThread } = useStudioNavigation();
  const toggleArchive = useThreadArchiveAction();
  const deleteThread = useThreadDeleteAction();
  const archived = (thread.archivedAt ?? null) !== null;
  const readOnly = thread.kind === 'workflow';
  const canDelete = !readOnly && archived && canDeleteThread(thread);
  const agentName = useAgentStore((state) => {
    if (!showAgentName) {
      return null;
    }
    const agentId = threadAgentId(thread);
    return agentId ? (state.items.find((item) => item.id === agentId)?.name ?? null) : null;
  });
  const running = useSessionStore((state) => Boolean(state.activeRuns[thread.id]));
  const waiting = useThreadWaiting(thread.id);
  const muted = viewerMutedIn(thread);
  const unread = thread.unread && !muted;
  const activity = threadActivity(thread, running, waiting);
  const metaRight =
    muted || activity ? (
      <span className="flex shrink-0 items-center gap-1.5">
        {muted ? (
          <BellOffIcon className="size-3 shrink-0 text-muted-foreground" aria-label="Muted" />
        ) : null}
        <RowActivityTrailing activity={activity} />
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
            className="max-w-16 truncate rounded-full px-1.5 text-[10px] text-muted-foreground leading-4"
          >
            {department.name}
          </span>
        ))}
      </span>
    ) : null;
  return (
    <SidebarCardRow
      testId={`conversation-${thread.id}`}
      selected={selected}
      unread={unread}
      archived={archived}
      dataAttributes={{ 'data-archived': archived ? 'true' : 'false' }}
      leading={
        <span className={cn('inline-flex shrink-0', dimmedAvatar && 'opacity-60')}>
          <ConversationLeading thread={thread} member={member} title={title} />
        </span>
      }
      title={title}
      meta={
        agentName
          ? `${agentName} · ${relativeTimeText(thread.updatedAt)}`
          : relativeTimeText(thread.updatedAt)
      }
      pinned={thread.pinned}
      metaRight={metaRight}
      tags={tags}
      actionsCount={readOnly ? 0 : Number(canDelete) + 1}
      actions={
        readOnly ? null : (
          <>
            <SidebarCardAction
              label={archived ? 'Restore thread' : 'Archive thread'}
              icon={archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
              data-testid={
                archived ? `conversation-restore-${thread.id}` : `conversation-archive-${thread.id}`
              }
              onClick={(event) => {
                event.stopPropagation();
                toggleArchive(thread);
              }}
            />
            {canDelete ? (
              <SidebarCardAction
                label="Delete thread"
                icon={<Trash2Icon />}
                destructive
                data-testid={`conversation-delete-${thread.id}`}
                onClick={(event) => {
                  event.stopPropagation();
                  deleteThread(thread, { navigate: selected });
                }}
              />
            ) : null}
          </>
        )
      }
      draggable={!readOnly}
      onDragStart={
        readOnly
          ? undefined
          : (event) => {
              event.dataTransfer.effectAllowed = 'copy';
              setEntityRefDrag(event.dataTransfer, {
                kind: 'thread',
                id: thread.id,
                name: thread.title,
              });
            }
      }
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
  const agentId =
    member?.actor.kind === 'agent' ? (member.agentId ?? thread.agentId ?? member.actor.id) : null;
  const agent = useAgentStore((state) =>
    agentId ? state.items.find((item) => item.id === agentId) : undefined,
  );
  if (thread.kind === 'workflow') {
    return (
      <span className="flex size-7 shrink-0 items-center justify-center">
        <ThreadKindIcon
          kind="workflow"
          className="size-4"
          icon={thread.icon}
          color={thread.color}
        />
      </span>
    );
  }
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
  if (member?.actor.kind === 'agent') {
    if (agent) {
      return (
        <AgentRecordAvatar agent={agent} title={title} className="size-7 rounded-lg text-[11px]" />
      );
    }
    return (
      <AgentAvatar
        initials={initialsFromName(member.actor.displayName)}
        color={member.actor.color}
        src={member.actor.avatar}
        title={title}
        className="size-7 rounded-lg text-[11px]"
      />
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
