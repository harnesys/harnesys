import { GitBranchIcon, PinIcon } from 'lucide-react';
import type { DragEvent, ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';
import { SIDEBAR_SELECTED_ROW } from '@/shared/ui/sidebar-row';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/ui/tooltip';
import { UnreadDot } from './unread-dot';

type CardDataAttributes = Record<`data-${string}`, string>;

const TITLE_TONE_CLASSES = {
  default: 'text-sidebar-foreground/80',
  muted: 'font-normal text-sidebar-foreground/65',
  strong: 'font-semibold text-sidebar-foreground/75',
} as const;

function actionPaddingClass(count: number): string {
  if (count === 1) {
    return 'group-hover/sidebar-card:pr-6';
  }
  if (count === 2) {
    return 'group-hover/sidebar-card:pr-12';
  }
  return 'group-hover/sidebar-card:pr-[4.25rem]';
}

export interface SidebarCardRowProps {
  leading: ReactNode;
  title: string;
  meta: ReactNode;
  metaRight?: ReactNode;
  unread?: boolean;
  emphasized?: boolean;
  pinned?: boolean;
  branched?: boolean;
  tags?: ReactNode;
  actions?: ReactNode;
  actionsCount?: number;
  selected?: boolean;
  archived?: boolean;
  testId?: string;
  dataAttributes?: CardDataAttributes;
  className?: string;
  buttonClassName?: string;
  titleClassName?: string;
  titleTone?: 'default' | 'muted' | 'strong';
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
  emphasized = false,
  pinned = false,
  branched = false,
  tags = null,
  actions = null,
  actionsCount,
  selected = false,
  archived = false,
  testId,
  dataAttributes,
  className,
  buttonClassName,
  titleClassName,
  titleTone = 'default',
  contentClassName,
  tooltip,
  draggable = false,
  onDragStart,
  onClick,
  onDoubleClick,
}: SidebarCardRowProps) {
  const resolvedActionsCount = actions ? (actionsCount ?? 1) : 0;
  const content = (
    <>
      <span className="row-span-2 flex">{leading}</span>
      <span
        className={cn(
          'flex min-w-0 items-center gap-1',
          resolvedActionsCount > 0 &&
            titleClassName === undefined &&
            actionPaddingClass(resolvedActionsCount),
          titleClassName,
          contentClassName,
        )}
      >
        {pinned ? (
          <PinIcon className="size-2.5 shrink-0 text-muted-foreground" aria-hidden />
        ) : null}
        {branched ? (
          <GitBranchIcon className="size-2.5 shrink-0 text-muted-foreground" aria-hidden />
        ) : null}
        <span
          className={cn(
            'min-w-0 truncate text-sm leading-4',
            unread || emphasized || selected
              ? 'font-medium text-sidebar-foreground'
              : TITLE_TONE_CLASSES[titleTone],
          )}
        >
          {title}
        </span>
        {unread ? <UnreadDot /> : null}
        {tags}
      </span>
      <span className={cn('flex min-w-0 items-baseline justify-between gap-2', contentClassName)}>
        <span className="min-w-0 truncate font-light font-mono text-muted-foreground text-xs leading-4">
          {meta}
        </span>
        {metaRight}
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
      'grid w-full min-w-0 grid-cols-[auto_minmax(0,1fr)] items-start gap-x-2.5 gap-y-0.5 rounded-md px-2 py-1.5 text-left',
      buttonClassName,
    ),
  };
  return (
    <div
      className={cn(
        'group/sidebar-card relative rounded-md transition-colors',
        !selected && 'hover:bg-sidebar-accent/70',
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
      {actions ? (
        <span className="absolute top-1 right-1 z-10 flex items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover/sidebar-card:opacity-100">
          {actions}
        </span>
      ) : null}
    </div>
  );
}
