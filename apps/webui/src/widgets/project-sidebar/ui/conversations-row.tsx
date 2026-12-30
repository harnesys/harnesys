import type { ThreadMemberRef } from '@harnesys/studio-shared';
import { ArchiveIcon, ArchiveRestoreIcon, BellOffIcon, HashIcon, Trash2Icon } from 'lucide-react';
import type { ReactNode } from 'react';
import { AgentRefAvatar, useAgentStore } from '@/entities/agent';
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
import { ContentGuardShield } from '@/shared/ui/content-guard-shield';
import { IconRef } from '@/shared/ui/icon';
import { UserAvatar } from '@/shared/ui/user-avatar';
import { threadAgentId } from '../model/all-threads-view';
import { RowActivityTrailing, threadActivity } from '../model/row-status';
import { openThreadRecord } from '../model/thread-actions';
import { useThreadDisplayIcon } from '../model/use-thread-display-icon';
import { SidebarCardAction } from './sidebar-card-action';
import { SidebarCardRow } from './sidebar-card-row';
import { ThreadKindIcon, threadKindTileClass, threadKindTileStyle } from './thread-kind-icon';

export interface ConversationDepartment {
  id: string;
  name: string;
}

export interface ConversationRowOptions {
  agentBadge?: boolean;
  showAgentName?: boolean;
}

interface ConversationRowProps {
  thread: Thread;
  viewerActorId: string | null;
  selected: boolean;
  onSelectDone: () => void;
  departments: readonly ConversationDepartment[];
  agentBadge?: boolean;
  showAgentName?: boolean;
}

export function ConversationRow({
  thread,
  viewerActorId,
  selected,
  onSelectDone,
  departments,
  agentBadge = false,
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
  const badgeAgent = useAgentStore((state) => {
    if (!agentBadge) {
      return null;
    }
    const agentId = threadAgentId(thread);
    return agentId ? (state.items.find((item) => item.id === agentId) ?? null) : null;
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
  const displayIcon = useThreadDisplayIcon(thread);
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
        <ConversationLeading
          thread={thread}
          member={member}
          displayIcon={displayIcon}
          badgeAgent={badgeAgent}
          showAgentBadge={agentBadge}
          title={title}
        />
      }
      title={title}
      titleTone="muted"
      meta={
        agentName
          ? `${agentName} · ${relativeTimeText(thread.updatedAt)}`
          : relativeTimeText(thread.updatedAt)
      }
      pinned={thread.pinned}
      metaRight={metaRight}
      tags={tags}
      actionsCount={readOnly ? 1 : Number(canDelete) + 1}
      actions={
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
  displayIcon: { icon: string | null; color: string | null };
  badgeAgent: { id: string; name: string; color: string | null; avatar: string | null } | null;
  showAgentBadge: boolean;
  title: string;
}

function ConversationLeading({
  thread,
  member,
  displayIcon,
  badgeAgent,
  showAgentBadge,
  title,
}: ConversationLeadingProps) {
  let leading: ReactNode;
  if (thread.kind === 'group') {
    leading = (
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
  } else if (thread.kind === 'direct' && member) {
    leading = (
      <UserAvatar
        name={member.actor.displayName}
        seed={member.actor.id}
        src={member.actor.avatar}
        color={member.actor.color}
        className="size-7 rounded-lg text-[11px]"
        title={title}
      />
    );
  } else {
    leading = (
      <span
        className={cn(
          'inline-flex size-7 shrink-0 items-center justify-center rounded-lg',
          threadKindTileClass(thread.kind, thread.origin, displayIcon.icon, displayIcon.color),
        )}
        style={threadKindTileStyle(thread.origin, displayIcon.icon, displayIcon.color)}
      >
        <ThreadKindIcon
          kind={thread.kind}
          origin={thread.origin}
          className="size-4"
          icon={displayIcon.icon}
          color={displayIcon.color}
        />
      </span>
    );
  }
  const badge =
    badgeAgent ??
    (member?.actor.kind === 'agent'
      ? {
          id: member.agentId ?? thread.agentId ?? member.actor.agentId ?? member.actor.id,
          name: member.actor.displayName,
          color: member.actor.color ?? null,
          avatar: member.actor.avatar ?? null,
        }
      : null);
  return (
    <span className="relative inline-flex shrink-0">
      {leading}
      <ContentGuardShield
        orgId={thread.orgId}
        target={{ kind: 'thread', threadId: thread.id }}
        className="absolute -top-1 -right-1 z-10"
      />
      {showAgentBadge && badge ? (
        <span
          aria-hidden
          className="pointer-events-none absolute -right-1 -bottom-1 inline-flex rounded-[5px] bg-sidebar p-[1px]"
        >
          <AgentRefAvatar
            agentId={badge.id}
            name={badge.name}
            color={badge.color}
            avatar={badge.avatar}
            title={badge.name}
            className="size-3.5 rounded-[4px] text-[7px] leading-none"
          />
        </span>
      ) : null}
    </span>
  );
}
