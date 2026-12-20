import { AlertCircleIcon, type LucideIcon } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';

export function ErrorNotice({
  title = 'Error',
  message,
  actions,
  children,
  mono = false,
  className,
  testId,
}: {
  title?: ReactNode;
  message?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  mono?: boolean;
  className?: string;
  testId?: string;
}) {
  const hasMessage = message !== undefined && message !== null && message !== '';
  return (
    <div
      role="alert"
      data-testid={testId}
      className={cn(
        'flex min-w-0 items-start gap-x-1 rounded-md bg-destructive/5 py-1 pr-2 pl-1 text-xs leading-4',
        className,
      )}
    >
      <span className="inline-flex size-4.5 shrink-0 items-center justify-center rounded-md bg-destructive/10 text-destructive">
        <AlertCircleIcon className="size-3 shrink-0" />
      </span>
      <div className="flex min-w-0 flex-1 flex-wrap items-start gap-x-2 gap-y-1">
        <span className="shrink-0 pt-0.5 font-medium text-destructive">{title}</span>
        {hasMessage ? (
          <div
            className={cn(
              'min-w-0 flex-1 basis-32 whitespace-pre-wrap break-words pt-0.5 text-destructive/90',
              mono && 'font-mono',
            )}
          >
            {message}
          </div>
        ) : null}
        {actions ? (
          <span className="ml-auto flex shrink-0 items-center gap-0.5">{actions}</span>
        ) : null}
        {children ? (
          <div className="w-full min-w-0 pt-0.5 text-destructive/90">{children}</div>
        ) : null}
      </div>
    </div>
  );
}

export function ErrorNoticeAction({
  icon: Icon,
  children,
  className,
  ...props
}: Omit<ComponentProps<typeof Button>, 'children' | 'size' | 'variant'> & {
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <Button
      type="button"
      size="xs"
      variant="ghost"
      {...props}
      className={cn(
        'h-5 gap-1 px-1.5 text-[11px] text-destructive/80 hover:bg-destructive/10 hover:text-destructive',
        className,
      )}
    >
      <Icon className="size-3 shrink-0" />
      {children}
    </Button>
  );
}
