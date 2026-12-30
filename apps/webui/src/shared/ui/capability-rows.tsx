import { ChevronRightIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';
import { StatusDot, type StatusDotTone } from '@/shared/ui/status-dot';
export function RowList({
  children,
  className,
  testId,
}: {
  children: ReactNode;
  className?: string;
  testId?: string;
}) {
  return (
    <div className={cn('flex flex-col divide-y divide-border/20', className)} data-testid={testId}>
      {children}
    </div>
  );
}
export const STICKY_PANE_HEADER = 'sticky top-0 z-10 bg-popover pt-2 pb-1';
export function Pane({
  label,
  count,
  description,
  extra,
  sticky = true,
  className,
  testId,
  children,
}: {
  label: string;
  count?: number;
  description?: ReactNode;
  extra?: ReactNode;
  sticky?: boolean;
  className?: string;
  testId?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-2', className)} data-testid={testId}>
      <RowHeader
        className={sticky ? STICKY_PANE_HEADER : undefined}
        label={label}
        count={count}
        description={description}
      >
        {extra}
      </RowHeader>
      {children}
    </div>
  );
}
export function RowHeader({
  label,
  count,
  description,
  className,
  children,
}: {
  label: string;
  count?: number;
  description?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div
      className={cn(
        'flex flex-wrap gap-x-2 gap-y-1.5',
        description ? 'py-1.5' : 'min-h-8 items-center',
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 basis-64 flex-col justify-center gap-0.5">
        <p className="flex min-w-0 items-baseline gap-2 font-medium text-sm">
          {label}
          {typeof count === 'number' ? (
            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
              {count}
            </span>
          ) : null}
        </p>
        {description ? (
          <p className="text-muted-foreground text-xs leading-4">{description}</p>
        ) : null}
      </div>
      {children ? (
        <div className="scrollbar-none flex max-w-full shrink-0 items-center gap-1 overflow-x-auto">
          {children}
        </div>
      ) : null}
    </div>
  );
}
const CHIP_TONES = {
  neutral: 'bg-muted text-muted-foreground',
  accent: 'bg-primary/15 text-primary',
  danger: 'bg-destructive/15 text-destructive',
  ok: 'bg-status-ok/15 text-status-ok',
  warn: 'bg-status-warn/15 text-status-warn',
  info: 'bg-status-info/15 text-status-info',
} as const;
export function RowChip({
  children,
  tone = 'neutral',
  testId,
}: {
  children: ReactNode;
  tone?: keyof typeof CHIP_TONES;
  testId?: string;
}) {
  return (
    <span
      className={cn(
        'flex shrink-0 items-center gap-1 rounded px-1 font-mono text-[9px] uppercase leading-4 tracking-wide',
        CHIP_TONES[tone],
      )}
      data-testid={testId}
    >
      {children}
    </span>
  );
}
interface RowProps {
  title: string;
  icon?: ReactNode;
  iconClassName?: string;
  mono?: boolean;
  muted?: boolean;
  meta?: ReactNode;
  chips?: ReactNode;
  status?: {
    tone: StatusDotTone;
    label: string;
  };
  summary?: ReactNode;
  onToggle?: () => void;
  expanded?: boolean;
  chevron?: 'expand' | 'open' | 'none';
  actions?: ReactNode;
  alwaysShowActions?: boolean;
  testId?: string;
  children?: ReactNode;
}
export function Row({
  title,
  icon,
  iconClassName,
  mono = true,
  muted = false,
  meta,
  chips,
  status,
  summary,
  onToggle,
  expanded = false,
  chevron = 'expand',
  actions,
  alwaysShowActions = false,
  testId,
  children,
}: RowProps) {
  const head = (
    <div className="flex min-w-0 flex-1 items-start gap-2">
      {chevron === 'none' ? null : (
        <ChevronRightIcon
          className={cn(
            'mt-[3px] size-3.5 shrink-0 text-muted-foreground transition-transform duration-150',
            !onToggle && 'opacity-0',
            onToggle && chevron === 'expand' && expanded && 'rotate-90',
          )}
        />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          {status ? (
            <StatusDot tone={status.tone} label={status.label} className="mb-px shrink-0" />
          ) : null}
          {icon ? (
            <span
              className={cn('shrink-0 text-muted-foreground', iconClassName ?? '[&_svg]:size-3.5')}
            >
              {icon}
            </span>
          ) : null}
          <span
            className={cn(
              'truncate text-sm leading-5',
              muted && 'text-muted-foreground',
              mono ? 'font-mono text-[13px]' : 'font-medium',
            )}
          >
            {title}
          </span>
          {meta ? (
            <span className="shrink-0 font-mono text-[10px] text-muted-foreground uppercase tracking-wide">
              {meta}
            </span>
          ) : null}
          {chips}
        </div>
        {summary ? (
          <div className="truncate text-muted-foreground text-xs leading-4">{summary}</div>
        ) : null}
      </div>
    </div>
  );
  return (
    <div
      className={cn(
        'group/row -mx-2 rounded-md px-2 transition-colors',
        expanded ? 'bg-muted/30' : 'hover:bg-muted/40',
      )}
      data-testid={testId}
    >
      <div className="flex items-center gap-2 px-2 py-2 pl-1">
        {onToggle ? (
          <button
            type="button"
            className="flex min-w-0 flex-1 items-start gap-2 text-left"
            aria-expanded={expanded}
            onClick={onToggle}
          >
            {head}
          </button>
        ) : (
          head
        )}
        <div
          className={cn(
            'flex shrink-0 items-center gap-1 transition-opacity duration-150',
            expanded || !actions || alwaysShowActions
              ? ''
              : 'opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100',
          )}
        >
          {actions}
        </div>
      </div>
      {onToggle && expanded && children ? <div className="pr-2 pb-2 pl-6">{children}</div> : null}
    </div>
  );
}
export const ROW_SECTION_DIVIDER = 'mt-5 border-border/40 border-t pt-3';
export function RowSection({
  label,
  count,
  actions,
  className,
  children,
}: {
  label: string;
  count?: number;
  className?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        ROW_SECTION_DIVIDER,
        'flex flex-col gap-2 first-of-type:mt-0 first-of-type:border-t-0 first-of-type:pt-1',
        className,
      )}
    >
      <div className="flex items-baseline gap-2">
        <p className="flex min-w-0 flex-1 items-baseline gap-1.5 font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
          {label}
          {typeof count === 'number' ? (
            <span className="font-mono font-normal normal-case tabular-nums">{count}</span>
          ) : null}
        </p>
        {actions ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : null}
      </div>
      {children}
    </div>
  );
}
export function RowItem({
  title,
  icon,
  description,
  chips,
  testId,
}: {
  title: string;
  icon?: ReactNode;
  description?: ReactNode;
  chips?: ReactNode;
  testId?: string;
}) {
  return (
    <div className="min-w-0 px-1 py-1" data-testid={testId}>
      <div className="flex min-w-0 items-baseline gap-1.5">
        {icon ? (
          <span className="shrink-0 self-center text-muted-foreground [&_svg]:size-3">{icon}</span>
        ) : null}
        <p className="min-w-0 truncate font-mono text-[12px] leading-snug">{title}</p>
        {chips}
      </div>
      {description ? (
        <p className="line-clamp-2 text-[11px] text-muted-foreground leading-snug">{description}</p>
      ) : null}
    </div>
  );
}
export function RowField({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex min-w-0 gap-2 px-1 py-0.5">
      <span className="w-20 shrink-0 pt-px font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
        {label}
      </span>
      <span className="wrap-anywhere min-w-0 font-mono text-[12px] leading-snug">{value}</span>
    </div>
  );
}
