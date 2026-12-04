import { BellOffIcon, MessageCircleIcon, PlusIcon } from 'lucide-react';
import { useSessionStore } from '@/entities/session';
import {
  otherPersonOf,
  type Thread,
  threadMembersOfKind,
  useThreadStore,
  viewerMutedIn,
} from '@/entities/thread';
import { openCreateChatDialog } from '@/features/create-chat';
import { useThreadWaiting } from '@/features/desk';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { useStudioNavigation } from '@/shared/config/navigation';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { UserAvatar } from '@/shared/ui/user-avatar';
import { rowStatusDot, runStatus, threadTime } from '../model/row-status';
import { openThreadRecord, useOpenThread } from '../model/thread-actions';
import { SidebarEmpty } from './sidebar-empty';

export function DirectMessagesSection({
  threads,
  activeThreadId,
  onSelectDone,
  loading = false,
}: {
  threads: Thread[];
  activeThreadId: string | null;
  onSelectDone: () => void;
  loading?: boolean;
}) {
  const viewerActorId = useThreadStore((state) => state.viewerActorId);
  const startChat = useStartChat();
  if (loading) {
    return (
      <div className="flex flex-col gap-1 px-1">
        <div className="h-6 w-full animate-pulse rounded bg-muted/50" />
        <div className="h-6 w-full animate-pulse rounded bg-muted/50" />
      </div>
    );
  }
  if (threads.length === 0) {
    return (
      <SidebarEmpty
        title="No direct messages"
        hint="Start a private conversation with a teammate."
        icon={MessageCircleIcon}
        actionLabel="New chat"
        onAction={startChat}
        testId="direct-messages-empty"
      />
    );
  }
  return (
    <div className="flex flex-col gap-0.5 pb-1" data-testid="direct-messages-section">
      {threads.map((thread) => (
        <DirectMessageRow
          key={thread.id}
          thread={thread}
          viewerActorId={viewerActorId}
          selected={activeThreadId === thread.id}
          onSelectDone={onSelectDone}
        />
      ))}
    </div>
  );
}

export function DirectMessagesSectionActions() {
  const startChat = useStartChat();
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      title="New chat"
      aria-label="New chat"
      data-testid="direct-message-create"
      onClick={startChat}
    >
      <PlusIcon className="size-3.5 text-sidebar-foreground/50 group-hover/button:text-sidebar-foreground" />
      <span className="sr-only">New chat</span>
    </Button>
  );
}

function useStartChat(): () => void {
  const openThread = useOpenThread();
  return () => {
    void openCreateChatDialog().then((threadId) => {
      const thread = threadId ? useThreadStore.getState().byId(threadId) : null;
      if (thread) {
        openThread(thread);
      }
    });
  };
}

function DirectMessageRow({
  thread,
  viewerActorId,
  selected,
  onSelectDone,
}: {
  thread: Thread;
  viewerActorId: string | null;
  selected: boolean;
  onSelectDone: () => void;
}) {
  const { openThread } = useStudioNavigation();
  const timeZone = useOrgTimeZone();
  const running = useSessionStore((state) => Boolean(state.activeRuns[thread.id]));
  const waiting = useThreadWaiting(thread.id);
  const other = otherPersonOf(thread, viewerActorId);
  const muted = viewerMutedIn(thread);
  const dot = rowStatusDot(runStatus(running, waiting), thread.unread && !muted);
  const people = threadMembersOfKind(thread, 'user');
  const title = other?.actor.displayName ?? people[0]?.actor.displayName ?? thread.title;
  const open = () => {
    if (!thread.orgId) {
      return;
    }
    openThreadRecord(thread, thread.orgId);
    openThread(thread.orgId, thread.id);
    onSelectDone();
  };
  return (
    <button
      type="button"
      className={cn(
        'group/dm relative flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-sidebar-accent/70',
        selected && 'bg-sidebar-accent/70 text-sidebar-accent-foreground',
      )}
      data-testid={`direct-message-${thread.id}`}
      data-selected={selected ? 'true' : 'false'}
      onClick={open}
    >
      <UserAvatar
        name={title}
        seed={other?.actor.id ?? thread.id}
        src={other?.actor.avatar ?? null}
        color={other?.actor.color ?? null}
        size="sm"
        title={title}
      />
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            'block truncate text-sm leading-4',
            thread.unread && !muted && 'font-medium',
          )}
        >
          {title}
        </span>
        <span className="mt-0.5 flex items-baseline justify-between gap-2">
          <span className="min-w-0 truncate font-mono text-[11px] text-muted-foreground leading-4">
            {threadTime(thread.updatedAt, timeZone)}
          </span>
          {muted ? (
            <BellOffIcon className="size-3 shrink-0 text-muted-foreground" aria-label="Muted" />
          ) : null}
        </span>
      </span>
      {dot}
    </button>
  );
}
