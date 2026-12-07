import { GitBranchIcon, PinIcon } from 'lucide-react';
import type { DragEvent, ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';
import { SIDEBAR_SELECTED_ROW, SidebarSelectedBar } from '@/shared/ui/sidebar-row';
import { UnreadDot } from './unread-dot';

export interface ThreadCardRowProps {
  leading: ReactNode;
  title: string;
  meta: ReactNode;
  unread?: boolean;
  pinned?: boolean;
  branched?: boolean;
  tags?: ReactNode;
  metaRight?: ReactNode;
  dot?: ReactNode;
  actions?: ReactNode;
  selected?: boolean;
  testId?: string;
  onClick: () => void;
  draggable?: boolean;
  onDragStart?: (event: DragEvent<HTMLButtonElement>) => void;
}

export function ThreadCardRow({
  leading,
  title,
  meta,
  unread = false,
  pinned = false,
  branched = false,
  tags = null,
  metaRight = null,
  dot = null,
  actions = null,
  selected = false,
  testId,
  onClick,
  draggable = false,
  onDragStart,
}: ThreadCardRowProps) {
  return (
    <button
      type="button"
      data-testid={testId}
      data-selected={selected ? 'true' : 'false'}
      draggable={draggable}
      onDragStart={onDragStart}
      onClick={onClick}
      className={cn(
        'group/thread-card relative flex w-full min-w-0 items-start gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-sidebar-accent/70',
        selected && SIDEBAR_SELECTED_ROW,
      )}
    >
      {selected ? <SidebarSelectedBar /> : null}
      {leading}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-1">
          {pinned ? (
            <PinIcon className="size-2.5 shrink-0 text-muted-foreground" aria-hidden />
          ) : null}
          {branched ? (
            <GitBranchIcon className="size-2.5 shrink-0 text-muted-foreground" aria-hidden />
          ) : null}
          <span
            className={cn(
              'min-w-0 truncate text-sm leading-4',
              unread ? 'font-medium text-sidebar-foreground' : 'text-sidebar-foreground/80',
            )}
          >
            {title}
          </span>
          {unread ? <UnreadDot /> : null}
          {tags}
        </span>
        <span className="mt-0.5 flex items-baseline justify-between gap-2">
          <span className="min-w-0 truncate font-mono text-muted-foreground text-xs leading-4">
            {meta}
          </span>
          {metaRight}
        </span>
      </span>
      {dot || actions ? (
        <span className="flex shrink-0 items-center gap-1 self-center">
          {dot}
          {actions ? (
            <span className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover/thread-card:opacity-100">
              {actions}
            </span>
          ) : null}
        </span>
      ) : null}
    </button>
  );
}
