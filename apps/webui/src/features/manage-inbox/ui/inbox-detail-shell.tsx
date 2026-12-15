import type { NotificationField } from '@harnesys/contracts';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';
import { DialogDescription, DialogTitle } from '@/shared/ui/dialog';

export function InboxDetailShell({
  children,
  footer,
}: {
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="flex max-h-[85vh] min-h-0 flex-col" data-testid="inbox-detail">
      <div className="min-h-0 overflow-y-auto px-6 pt-5 pr-12 pb-5">{children}</div>
      {footer ? (
        <div className="shrink-0 border-border/70 border-t bg-muted/20 px-6 py-4">{footer}</div>
      ) : null}
    </div>
  );
}

export function InboxDetailHeader({
  icon: Icon,
  iconClassName,
  label,
  status,
  title,
  meta,
}: {
  icon: LucideIcon;
  iconClassName: string;
  label: string;
  status?: ReactNode;
  title: string;
  meta?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-3.5">
      <div className="flex items-start gap-3">
        <span
          className={cn(
            'mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-[10px]',
            iconClassName,
          )}
        >
          <Icon className="size-[18px]" aria-hidden />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="font-medium text-[11px] text-muted-foreground">{label}</span>
            {status}
          </div>
          <DialogTitle className="break-words font-heading font-medium text-[17px] text-foreground leading-snug">
            {title}
          </DialogTitle>
          <DialogDescription className="sr-only">{title}</DialogDescription>
        </div>
      </div>
      {meta ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pl-12 text-[12px] text-muted-foreground">
          {meta}
        </div>
      ) : null}
    </header>
  );
}

export function InboxDetailMetaSeparator() {
  return <span aria-hidden className="h-3 w-px bg-border" />;
}

export function InboxDetailFields({ fields }: { fields: NotificationField[] }) {
  return (
    <dl className="overflow-hidden rounded-xl border border-border/70 bg-muted/20">
      {fields.map((field, index) => (
        <div
          key={`${field.label}-${index}`}
          className={cn(
            'grid grid-cols-[minmax(72px,auto)_minmax(0,1fr)] items-baseline gap-3 px-3.5 py-2.5',
            index > 0 && 'border-border/60 border-t',
          )}
        >
          <dt className="font-medium text-[11px] text-muted-foreground">{field.label}</dt>
          <dd className="min-w-0 break-words text-[13px] text-foreground/90">
            {field.href ? (
              <a
                href={field.href}
                className="underline decoration-border underline-offset-2 hover:text-foreground"
              >
                {field.value}
              </a>
            ) : (
              field.value
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function InboxDetailStatus({
  tone,
  children,
}: {
  tone?: 'live' | 'muted' | 'warn';
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 font-medium text-[11px]',
        tone === 'warn' ? 'text-status-warn' : 'text-muted-foreground',
      )}
    >
      {tone === 'live' ? <span className="size-1.5 rounded-full bg-live" /> : null}
      {children}
    </span>
  );
}
