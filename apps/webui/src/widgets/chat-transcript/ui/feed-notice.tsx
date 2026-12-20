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
const TONE_CHIP: Record<FeedNoticeTone, string> = {
  neutral: 'bg-muted-foreground/10 text-muted-foreground',
  live: 'bg-live/10 text-live',
  accent: 'bg-foreground/[0.06] text-foreground/70',
  danger: 'bg-destructive/10 text-destructive',
  info: 'bg-status-info/10 text-status-info',
  violet: 'bg-status-violet/10 text-status-violet',
  success: 'bg-status-ok/10 text-status-ok',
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
interface NoticeHeaderProps {
  tone: FeedNoticeTone;
  Icon: LucideIcon;
  iconSlot?: ReactNode;
  label: string;
  labelColor?: string;
  meta?: ReactNode;
  pending: boolean;
  actions?: ReactNode;
  collapsible: boolean;
  open: boolean;
}
function NoticeHeader({
  tone,
  Icon,
  iconSlot,
  label,
  labelColor,
  meta,
  pending,
  actions,
  collapsible,
  open,
}: NoticeHeaderProps) {
  return (
    <>
      <span
        className={cn(
          'inline-flex size-4.5 shrink-0 items-center justify-center rounded-md',
          labelColor ? 'bg-foreground/[0.05]' : TONE_CHIP[tone],
        )}
        style={labelColor ? { color: labelColor } : undefined}
      >
        {iconSlot ?? <Icon className={cn('size-3 shrink-0', pending && 'thinking-icon-pulse')} />}
      </span>
      <span
        className={cn(
          'inline-flex min-w-0 items-center font-medium text-[11px] leading-4',
          labelColor ? '' : TONE_LABEL[tone],
        )}
        style={labelColor ? { color: labelColor } : undefined}
      >
        <span className={cn('truncate', pending && 'thinking-text-pulse')}>{label}</span>
      </span>
      {meta ? (
        <span className="inline-flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted-foreground leading-4">
          {meta}
        </span>
      ) : null}
      {actions ? <span className="ml-auto flex shrink-0 items-center gap-1">{actions}</span> : null}
      {collapsible ? (
        <span
          aria-hidden
          className={cn(
            'inline-flex shrink-0 items-center justify-center p-0.5',
            !actions && 'ml-auto',
          )}
        >
          <ChevronRightIcon
            className={cn(
              'size-3.5 shrink-0 text-muted-foreground/40 transition-transform duration-150',
              'group-hover:text-muted-foreground/70',
              open && 'rotate-90',
            )}
          />
        </span>
      ) : null}
    </>
  );
}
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
  plain = false,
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
  plain?: boolean;
}) {
  const [open, setOpen] = useState(!collapsible || defaultOpen);
  const headerProps: NoticeHeaderProps = {
    tone,
    Icon,
    iconSlot,
    label,
    labelColor,
    meta,
    pending,
    actions,
    collapsible,
    open,
  };
  const headerClass = 'flex min-h-6 w-full flex-wrap items-center gap-x-1 gap-y-1 py-0.5 pr-2 pl-1';
  return (
    <div
      data-testid={testId}
      data-open={collapsible ? open : undefined}
      className={cn(
        'relative overflow-hidden rounded-md transition-colors',
        plain ? 'bg-transparent' : 'border border-border/50 bg-card/55',
        collapsible && 'group',
        collapsible && !open ? 'w-fit max-w-full' : 'w-full',
        className,
      )}
    >
      {collapsible ? (
        <div className="relative">
          <button
            type="button"
            aria-expanded={open}
            aria-label={`${open ? 'Collapse' : 'Expand'} ${label}`}
            onClick={() => setOpen((value) => !value)}
            className={cn(
              'absolute inset-0 z-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-inset',
              plain ? 'bg-transparent' : 'hover:bg-foreground/[0.03]',
            )}
          />
          <div
            className={cn(
              headerClass,
              'pointer-events-none relative z-10 text-left [&_a]:pointer-events-auto [&_button]:pointer-events-auto',
            )}
          >
            <NoticeHeader {...headerProps} />
          </div>
        </div>
      ) : (
        <div className={headerClass}>
          <NoticeHeader {...headerProps} />
        </div>
      )}
      {open && (children || footer) ? (
        <div
          className={cn('flex flex-col gap-2 px-2.5 py-2', !plain && 'border-border/40 border-t')}
        >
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
