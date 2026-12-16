import { ChevronRightIcon, type LucideIcon } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { cn } from '@/shared/lib/utils';
export type FeedNoticeTone =
  | 'neutral'
  | 'live'
  | 'accent'
  | 'danger'
  | 'info'
  | 'violet'
  | 'success';
const TONE_RAIL: Record<FeedNoticeTone, string> = {
  neutral: 'bg-muted-foreground/30',
  live: 'bg-live',
  accent: 'bg-foreground/20',
  danger: 'bg-destructive/80',
  info: 'bg-status-info/80',
  violet: 'bg-status-violet/80',
  success: 'bg-status-ok/80',
};
const TONE_LABEL: Record<FeedNoticeTone, string> = {
  neutral: 'text-muted-foreground',
  live: 'text-live',
  accent: 'text-foreground/75',
  danger: 'text-destructive',
  info: 'text-status-info',
  violet: 'text-status-violet',
  success: 'text-status-ok',
};
export function FeedNotice({
  tone = 'neutral',
  icon: Icon,
  iconSlot,
  label,
  labelColor,
  meta,
  pending = false,
  actions,
  children,
  footer,
  className,
  testId,
  collapsible = false,
  defaultOpen = false,
}: {
  tone?: FeedNoticeTone;
  icon: LucideIcon;
  iconSlot?: ReactNode;
  label: string;
  labelColor?: string;
  meta?: ReactNode;
  pending?: boolean;
  actions?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  className?: string;
  testId?: string;
  collapsible?: boolean;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(!collapsible || defaultOpen);
  const header = (
    <>
      {collapsible ? (
        <ChevronRightIcon
          className={cn(
            'size-3.5 shrink-0 text-muted-foreground/50 transition-transform duration-150',
            'group-hover:text-muted-foreground',
            open && 'rotate-90',
          )}
        />
      ) : null}
      <span
        className={cn(
          'inline-flex items-center gap-1.5 font-medium text-[11px]',
          labelColor ? '' : TONE_LABEL[tone],
        )}
        style={labelColor ? { color: labelColor } : undefined}
      >
        {iconSlot ?? <Icon className={cn('size-3.5 shrink-0', pending && 'thinking-icon-pulse')} />}
        <span className={cn('tracking-[0.01em]', pending && 'thinking-text-pulse')}>{label}</span>
      </span>
      {meta ? (
        <span className="inline-flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground/90">
          {meta}
        </span>
      ) : null}
      {actions ? <span className="ml-auto flex shrink-0 items-center gap-1">{actions}</span> : null}
    </>
  );
  return (
    <div
      data-testid={testId}
      className={cn(
        'relative overflow-hidden rounded-lg border border-border/60 bg-card/60',
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          'absolute inset-y-0 left-0 w-[2px]',
          TONE_RAIL[tone],
          pending && 'opacity-70',
        )}
      />
      {collapsible ? (
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          className="group flex w-full cursor-pointer flex-wrap items-center gap-x-2 gap-y-1 py-2 pr-3 pl-3.5 text-left transition-colors hover:bg-foreground/[0.025] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-inset"
        >
          {header}
        </button>
      ) : (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 py-2 pr-3 pl-3.5">{header}</div>
      )}
      {open && (children || footer) ? (
        <div className="flex flex-col gap-2.5 px-3.5 pt-0.5 pb-3">
          {children ? <div className="text-sm leading-relaxed">{children}</div> : null}
          {footer ? (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
              {footer}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
export function FeedNoticeMetaSep() {
  return <span className="text-border">·</span>;
}
