import type { Thread } from '@/entities/thread';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { formatDayTime } from '@/shared/lib/format-clock';
import { RowActivityTrailing } from '../model/row-status';
import { SidebarCardRow } from './sidebar-card-row';
import { ThreadKindIcon } from './thread-kind-icon';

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
  return (
    <SidebarCardRow
      testId={`inbox-thread-${thread.id}`}
      selected={selected}
      leading={
        <span className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center text-muted-foreground group-data-[collapsible=icon]:mt-0">
          <ThreadKindIcon
            kind={thread.kind}
            className="size-4"
            icon={thread.icon}
            color={thread.color}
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
