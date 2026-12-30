import { type LucideIcon, PlusIcon } from 'lucide-react';
import { cn } from '@/shared/lib/utils';

type SidebarEmptyProps = Omit<React.ComponentProps<'button'>, 'title'> & {
  title: string;
  hint?: string;
  icon: LucideIcon;
  actionLabel?: string;
  actionIcon?: LucideIcon;
  actionIconClassName?: string;
  interactive?: boolean;
  onAction?: () => void;
  testId?: string;
};

export function SidebarEmpty({
  title,
  hint,
  icon: Icon,
  actionLabel,
  actionIcon: ActionIcon = PlusIcon,
  actionIconClassName,
  interactive = false,
  onAction,
  testId,
  className,
  ...rest
}: SidebarEmptyProps) {
  const clickable = interactive || Boolean(onAction);
  const rootClass = cn(
    'group/empty my-0.5 flex w-full select-none flex-col items-center justify-center gap-1.5 rounded-lg border border-sidebar-border border-dashed px-2.5 py-3 text-center group-data-[collapsible=icon]:hidden',
    clickable && 'cursor-pointer transition-colors hover:bg-sidebar-accent/40',
    className,
  );
  const body = (
    <>
      {Icon ? (
        <span className="flex size-7 shrink-0 items-center justify-center rounded-full border bg-sidebar-accent/40 text-muted-foreground/50 transition-colors group-hover/empty:bg-sidebar-accent group-hover/empty:text-muted-foreground">
          <Icon className="size-3.5" aria-hidden />
        </span>
      ) : null}
      <span className="flex min-w-0 flex-col items-center">
        <span className="block font-medium text-[11px] text-sidebar-foreground/75 leading-tight">
          {title}
        </span>
        {hint ? (
          <span className="mt-0.5 block max-w-40 text-balance text-[10px] text-muted-foreground/60 leading-snug">
            {hint}
          </span>
        ) : null}
      </span>
      {actionLabel ? (
        <span
          className={cn(
            'mt-0.5 inline-flex items-center gap-0.5 font-medium text-[10px] text-muted-foreground/70 transition-colors',
            clickable && 'group-hover/empty:text-sidebar-foreground',
          )}
        >
          <ActionIcon className={cn('size-3', actionIconClassName)} aria-hidden />
          {actionLabel}
        </span>
      ) : null}
    </>
  );
  if (!clickable) {
    return (
      <div data-testid={testId} className={rootClass}>
        {body}
      </div>
    );
  }
  return (
    <button type="button" data-testid={testId} className={rootClass} onClick={onAction} {...rest}>
      {body}
    </button>
  );
}
