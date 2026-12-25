import { ChevronRightIcon, PlusIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Card } from '@/shared/ui/card';

export function EntityIconTile({
  children,
  tone = 'neutral',
  size = 'md',
  className,
}: {
  children: ReactNode;
  tone?: 'neutral' | 'accent';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center rounded-lg border bg-muted/30 text-muted-foreground [&_svg]:size-4',
        size === 'sm' && 'size-7 rounded-md [&_svg]:size-3.5',
        size === 'md' && 'size-9',
        size === 'lg' && 'size-11 rounded-xl [&_svg]:size-5',
        tone === 'accent' && 'border-primary/25 bg-primary/10 text-primary',
        className,
      )}
      aria-hidden="true"
    >
      {children}
    </span>
  );
}

export function EntityCard({
  icon,
  title,
  subtitle,
  status,
  description,
  meta,
  footerStart,
  action,
  onOpen,
  children,
  className,
  compact = false,
  testId,
}: {
  icon?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  status?: ReactNode;
  description?: ReactNode;
  meta?: ReactNode;
  footerStart?: ReactNode;
  action?: ReactNode;
  onOpen?: () => void;
  children?: ReactNode;
  className?: string;
  compact?: boolean;
  testId?: string;
}) {
  const body = (
    <>
      <div className="flex min-w-0 items-start gap-3">
        {icon}
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="truncate font-medium text-sm">{title}</span>
            {status}
          </div>
          {subtitle ? (
            <span className="truncate text-muted-foreground text-xs">{subtitle}</span>
          ) : null}
        </div>
      </div>
      {description ? (
        <p
          className={cn(
            'line-clamp-2 text-muted-foreground',
            compact ? 'text-xs leading-4' : 'text-[13px] leading-5',
          )}
        >
          {description}
        </p>
      ) : null}
      {meta ? (
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-xs [&_svg]:size-3.5">
          {meta}
        </div>
      ) : null}
      {children}
    </>
  );
  return (
    <Card
      size="sm"
      className={cn(
        'min-w-0 gap-0 py-0 transition-colors',
        onOpen && 'hover:ring-foreground/20',
        className,
      )}
      data-testid={testId}
    >
      {onOpen ? (
        <button
          type="button"
          className={cn(
            'flex min-w-0 flex-1 flex-col text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-inset',
            compact ? 'gap-2 p-3' : 'gap-3 p-4',
          )}
          onClick={onOpen}
        >
          {body}
        </button>
      ) : (
        <div className={cn('flex min-w-0 flex-1 flex-col', compact ? 'gap-2 p-3' : 'gap-3 p-4')}>
          {body}
        </div>
      )}
      {footerStart || action ? (
        <div
          className={cn(
            'flex min-w-0 items-center gap-2 border-t text-xs',
            compact ? 'px-2 py-1' : 'px-3 py-2',
          )}
        >
          <span className="min-w-0 flex-1 truncate text-muted-foreground">{footerStart}</span>
          {action}
        </div>
      ) : null}
    </Card>
  );
}

export function EntityCardAction({
  children,
  onClick,
  disabled,
  compact = false,
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size={compact ? 'xs' : 'sm'}
      className="shrink-0 text-muted-foreground hover:text-foreground"
      disabled={disabled}
      onClick={onClick}
    >
      {children}
      <ChevronRightIcon className={compact ? 'size-3' : 'size-3.5'} />
    </Button>
  );
}

export function EntityAddCard({
  title,
  description,
  onClick,
  disabled,
  testId,
}: {
  title: string;
  description?: string;
  onClick?: () => void;
  disabled?: boolean;
  testId?: string;
}) {
  return (
    <button
      type="button"
      className="flex min-h-36 flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed px-4 py-6 text-center text-muted-foreground transition-colors hover:border-foreground/20 hover:bg-muted/30 hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
      disabled={disabled}
      onClick={onClick}
      data-testid={testId}
    >
      <PlusIcon className="size-4" />
      <span className="font-medium text-sm">{title}</span>
      {description ? <span className="text-xs">{description}</span> : null}
    </button>
  );
}

export function EntityCardGrid({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2', className)}>{children}</div>
  );
}
