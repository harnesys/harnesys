import { GitBranchIcon, PinIcon } from 'lucide-react';
import type { DragEvent, ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';
import { SIDEBAR_SELECTED_ROW } from '@/shared/ui/sidebar-row';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/ui/tooltip';
import { UnreadDot } from './unread-dot';

type CardDataAttributes = Record<`data-${string}`, string>;

export interface SidebarCardRowProps {
  leading: ReactNode;
  title: string;
  meta: ReactNode;
  metaRight?: ReactNode;
  unread?: boolean;
  pinned?: boolean;
  branched?: boolean;
  tags?: ReactNode;
  dot?: ReactNode;
  actions?: ReactNode;
  selected?: boolean;
  archived?: boolean;
  testId?: string;
  dataAttributes?: CardDataAttributes;
  className?: string;
  buttonClassName?: string;
  contentClassName?: string;
  tooltip?: ReactNode;
  draggable?: boolean;
  onDragStart?: (event: DragEvent<HTMLButtonElement>) => void;
  onClick: () => void;
  onDoubleClick?: () => void;
}

export function SidebarCardRow({
  leading,
  title,
  meta,
  metaRight = null,
  unread = false,
  pinned = false,
  branched = false,
  tags = null,
  dot = null,
  actions = null,
  selected = false,
  archived = false,
  testId,
  dataAttributes,
  className,
  buttonClassName,
  contentClassName,
  tooltip,
  draggable = false,
  onDragStart,
  onClick,
  onDoubleClick,
}: SidebarCardRowProps) {
  const content = (
    <>
      {leading}
      <span className={cn('flex min-w-0 flex-1 flex-col', contentClassName)}>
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
    </>
  );
  const buttonProps = {
    type: 'button' as const,
    draggable,
    onDragStart,
    onClick,
    onDoubleClick,
    className: cn(
      'flex min-w-0 flex-1 items-start gap-2.5 rounded-md px-2 py-1.5 text-left',
      buttonClassName,
    ),
  };
  return (
    <div
      className={cn(
        'group/sidebar-card relative flex w-full min-w-0 items-start rounded-md transition-colors hover:bg-sidebar-accent/70',
        selected && SIDEBAR_SELECTED_ROW,
        archived && 'opacity-60 focus-within:opacity-100 hover:opacity-100',
        className,
      )}
      data-testid={testId}
      data-selected={selected ? 'true' : 'false'}
      {...dataAttributes}
    >
      {tooltip === undefined ? (
        <button {...buttonProps}>{content}</button>
      ) : (
        <Tooltip>
          <TooltipTrigger render={<button {...buttonProps} />}>{content}</TooltipTrigger>
          <TooltipContent side="right">{tooltip}</TooltipContent>
        </Tooltip>
      )}
      {dot || actions ? (
        <span className="flex shrink-0 items-center gap-1 self-center pr-1">
          {dot}
          {actions ? (
            <span className="flex items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover/sidebar-card:opacity-100">
              {actions}
            </span>
          ) : null}
        </span>
      ) : null}
    </div>
  );
}
