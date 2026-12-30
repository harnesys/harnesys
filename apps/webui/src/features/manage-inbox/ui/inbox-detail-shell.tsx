import type { NotificationField } from '@harnesys/contracts';
import type { LucideIcon } from 'lucide-react';
import { ChevronDownIcon, ChevronUpIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { formatDateTime } from '@/shared/lib/format-clock';
import { cn } from '@/shared/lib/utils';
import { DialogDescription, DialogTitle } from '@/shared/ui/dialog';
import { StatusDot } from '@/shared/ui/status-dot';
import {
  formatStatusKey,
  isIsoTimestampText,
  isTechnicalNotificationField,
  notificationStatusTone,
  shortTechnicalValue,
} from '../model/notification-fact';

export function InboxDetailShell({
  header,
  children,
  footer,
}: {
  header?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="flex max-h-[min(88vh,860px)] min-h-0 flex-col" data-testid="inbox-detail">
      {header ? (
        <div className="shrink-0 px-6 pt-5 pb-2" data-testid="inbox-detail-header">
          {header}
        </div>
      ) : null}
      <div
        className={cn('min-h-0 flex-1 overflow-y-auto px-6 pb-6', header ? 'pt-2' : 'pt-5')}
        data-testid="inbox-detail-body"
      >
        {children}
      </div>
      {footer ? (
        <div className="shrink-0 rounded-b-xl border-t bg-[var(--popover-footer)] px-4 py-3 [&_[data-slot=button]]:h-8">
          {footer}
        </div>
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
    <header className="flex flex-col gap-3">
      <div className="flex items-start gap-3 pr-7">
        <span
          className={cn(
            'mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-[9px]',
            iconClassName,
          )}
        >
          <Icon className="size-4" aria-hidden />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium text-[12px] text-muted-foreground">{label}</span>
            {status}
          </div>
          <DialogTitle className="break-words font-heading font-medium text-[17px] text-foreground leading-snug">
            {title}
          </DialogTitle>
          <DialogDescription className="sr-only">{title}</DialogDescription>
        </div>
      </div>
      {meta ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pl-11 text-[12px] text-muted-foreground">
          {meta}
        </div>
      ) : null}
    </header>
  );
}

export function InboxDetailMetaSeparator() {
  return <span aria-hidden className="h-3 w-px bg-border/70" />;
}

export function InboxDetailFields({ fields }: { fields: NotificationField[] }) {
  if (fields.length === 0) {
    return null;
  }
  const primary = fields.filter((field) => !isTechnicalNotificationField(field));
  const technical = primary.length > 0 ? fields.filter(isTechnicalNotificationField) : [];
  const visible = primary.length > 0 ? primary : fields;
  return (
    <div className="flex flex-col gap-2">
      <FactList fields={visible} />
      {technical.length > 0 ? <TechnicalFields fields={technical} /> : null}
    </div>
  );
}

function FactList({ fields }: { fields: NotificationField[] }) {
  return (
    <dl className="grid grid-cols-[88px_minmax(0,1fr)] gap-x-3 gap-y-2">
      {fields.map((field, index) => (
        <div key={`${field.label}-${index}`} className="contents">
          <dt className="break-words pt-px font-medium text-[11.5px] text-muted-foreground">
            {field.label}
          </dt>
          <dd className="min-w-0 break-words text-[13px] text-foreground/90 leading-relaxed">
            <FactValue field={field} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

function TechnicalFields({ fields }: { fields: NotificationField[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col items-start gap-1.5">
      <button
        type="button"
        className="inline-flex items-center gap-1 rounded text-[11px] text-muted-foreground transition-colors hover:text-foreground"
        aria-expanded={open}
        onClick={() => {
          setOpen((value) => !value);
        }}
      >
        Details
        <span className="font-mono tabular-nums">{fields.length}</span>
        {open ? (
          <ChevronUpIcon className="size-3 shrink-0" aria-hidden />
        ) : (
          <ChevronDownIcon className="size-3 shrink-0" aria-hidden />
        )}
      </button>
      {open ? <FactList fields={fields} /> : null}
    </div>
  );
}

function FactValue({ field }: { field: NotificationField }) {
  const timeZone = useOrgTimeZone();
  if (field.label === 'Status') {
    const tone = notificationStatusTone(field.value);
    const dotTone = tone === 'idle' ? 'off' : tone;
    return (
      <span className="inline-flex items-center gap-1.5">
        <StatusDot tone={dotTone} />
        <span className="font-medium text-[12.5px]">{formatStatusKey(field.value)}</span>
      </span>
    );
  }
  if (field.href) {
    return (
      <a
        href={field.href}
        title={field.href}
        className="text-foreground underline decoration-border underline-offset-2 transition-colors hover:decoration-foreground"
      >
        {field.value}
      </a>
    );
  }
  if (isIsoTimestampText(field.value)) {
    return (
      <time dateTime={field.value} className="tabular-nums">
        {formatDateTime(field.value, timeZone)}
      </time>
    );
  }
  if (isTechnicalNotificationField(field)) {
    return (
      <span className="font-mono text-[11.5px]" title={field.value}>
        {shortTechnicalValue(field.value)}
      </span>
    );
  }
  return <span className="whitespace-pre-wrap">{field.value}</span>;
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
      {tone === 'warn' ? <StatusDot tone="warn" /> : null}
      {children}
    </span>
  );
}
