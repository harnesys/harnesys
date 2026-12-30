import { ArchiveIcon, ArchiveRestoreIcon } from 'lucide-react';
import type { Thread } from '@/entities/thread';
import { useThreadArchiveAction } from '@/features/manage-thread-members';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { formatDayTime } from '@/shared/lib/format-clock';
import { cn } from '@/shared/lib/utils';
import { ContentGuardShield } from '@/shared/ui/content-guard-shield';
import { RowActivityTrailing } from '../model/row-status';
import { useThreadDisplayIcon } from '../model/use-thread-display-icon';
import { SidebarCardAction } from './sidebar-card-action';
import { SidebarCardRow } from './sidebar-card-row';
import { ThreadKindIcon, threadKindTileClass, threadKindTileStyle } from './thread-kind-icon';

export function InboxThreadRow({
  thread,
  agentName,
  selected,
  onSelect,
}: {
  thread: Thread;
  agentName: string;
  selected: boolean;
  onSelect: () => void;
}) {
  const timeZone = useOrgTimeZone();
  const toggleArchive = useThreadArchiveAction();
  const displayIcon = useThreadDisplayIcon(thread);
  const archived = (thread.archivedAt ?? null) !== null;
  return (
    <SidebarCardRow
      testId={`inbox-thread-${thread.id}`}
      selected={selected}
      archived={archived}
      actionsCount={1}
      actions={
        <SidebarCardAction
          label={archived ? 'Restore thread' : 'Archive thread'}
          icon={archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
          data-testid={
            archived ? `inbox-thread-restore-${thread.id}` : `inbox-thread-archive-${thread.id}`
          }
          onClick={(event) => {
            event.stopPropagation();
            toggleArchive(thread);
          }}
        />
      }
      leading={
        <span
          className={cn(
            'relative mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-lg group-data-[collapsible=icon]:mt-0',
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
          <ContentGuardShield
            orgId={thread.orgId}
            target={{ kind: 'thread', threadId: thread.id }}
            className="absolute -top-1 -right-1 z-10"
          />
        </span>
      }
      title={thread.title}
      meta={`${agentName} · ${formatDayTime(thread.updatedAt, timeZone)}`}
      metaRight={
        <RowActivityTrailing
          activity={thread.lastError ? 'error' : 'waiting'}
          title={thread.lastError?.message}
        />
      }
      tooltip={thread.lastError ? `${thread.title} — ${thread.lastError.message}` : thread.title}
      className="group-data-[collapsible=icon]:flex group-data-[collapsible=icon]:justify-center"
      buttonClassName="group-data-[collapsible=icon]:size-8 group-data-[collapsible=icon]:place-items-center group-data-[collapsible=icon]:p-0"
      contentClassName="group-data-[collapsible=icon]:hidden"
      onClick={onSelect}
    />
  );
}
