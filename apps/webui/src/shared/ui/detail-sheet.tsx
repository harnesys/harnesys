import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';
import {
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/shared/ui/sheet';

export function DetailSheetContent({
  children,
  className,
  testId,
}: {
  children: ReactNode;
  className?: string;
  testId?: string;
}) {
  return (
    <SheetContent
      side="right"
      className={cn(
        'flex flex-col gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-lg',
        className,
      )}
      data-testid={testId}
    >
      {children}
    </SheetContent>
  );
}

export function DetailSheetHeader({
  icon,
  title,
  badges,
  description,
  actions,
  testId,
}: {
  icon?: ReactNode;
  title: ReactNode;
  badges?: ReactNode;
  description: ReactNode;
  actions?: ReactNode;
  testId?: string;
}) {
  return (
    <SheetHeader className="gap-2 border-b px-5 py-4 pr-12" data-testid={testId}>
      <div className="flex min-w-0 items-start gap-3">
        {icon}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <SheetTitle className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="truncate">{title}</span>
            {badges}
          </SheetTitle>
          <SheetDescription className="flex min-w-0 flex-wrap items-center gap-1.5">
            {description}
          </SheetDescription>
          {actions ? <div className="flex flex-wrap items-center gap-2 pt-1">{actions}</div> : null}
        </div>
      </div>
    </SheetHeader>
  );
}

export function DetailSheetBody({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex min-h-0 flex-1 flex-col overflow-y-auto', className)}>{children}</div>
  );
}

export function DetailSheetFooter({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <SheetFooter
      className={cn('mt-0 flex-row flex-wrap items-center gap-2 border-t px-5 py-3', className)}
    >
      {children}
    </SheetFooter>
  );
}

export function DetailSection({
  title,
  count,
  actions,
  children,
  className,
}: {
  title: string;
  count?: number;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('flex flex-col gap-2.5 border-border/40 border-b px-5 py-4', className)}>
      <div className="flex min-w-0 items-center gap-2">
        <h3 className="flex min-w-0 flex-1 items-baseline gap-1.5 font-medium text-sm">
          <span className="truncate">{title}</span>
          {typeof count === 'number' ? (
            <span className="font-mono font-normal text-[11px] text-muted-foreground tabular-nums">
              {count}
            </span>
          ) : null}
        </h3>
        {actions ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function DetailKeyValue({
  label,
  children,
  mono,
  stacked = false,
}: {
  label: string;
  children: ReactNode;
  mono?: boolean;
  stacked?: boolean;
}) {
  if (stacked) {
    return (
      <div className="flex min-w-0 flex-col gap-1 text-sm">
        <dt className="text-muted-foreground text-xs leading-4">{label}</dt>
        <dd className={cn('wrap-anywhere min-w-0 leading-5', mono && 'font-mono text-xs')}>
          {children}
        </dd>
      </div>
    );
  }
  return (
    <div className="flex min-w-0 items-start gap-3 text-sm">
      <dt className="w-28 shrink-0 text-muted-foreground text-xs leading-5">{label}</dt>
      <dd className={cn('wrap-anywhere min-w-0 flex-1 leading-5', mono && 'font-mono text-xs')}>
        {children}
      </dd>
    </div>
  );
}

export function DetailKeyValueList({ children }: { children: ReactNode }) {
  return <dl className="flex flex-col gap-1.5">{children}</dl>;
}
