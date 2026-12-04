import { SearchIcon, XIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@/shared/ui/input-group';

export function SettingsPageHead({
  title,
  count,
  description,
  actions,
}: {
  title: string;
  count?: number;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div
      className="flex min-w-0 flex-wrap items-start gap-x-6 gap-y-3"
      data-testid="settings-page-head"
    >
      <div className="flex min-w-0 flex-1 basis-80 flex-col gap-1.5">
        <h1 className="flex items-center gap-2.5 font-semibold text-2xl tracking-tight">
          {title}
          {typeof count === 'number' ? (
            <span className="rounded-md bg-muted px-1.5 py-0.5 font-medium font-mono text-muted-foreground text-xs tabular-nums">
              {count}
            </span>
          ) : null}
        </h1>
        {description ? (
          <p className="max-w-2xl text-muted-foreground text-sm leading-relaxed">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2 pt-0.5">{actions}</div> : null}
    </div>
  );
}

export function SettingsPageBar({
  start,
  actions,
  className,
}: {
  start?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  if (!start && !actions) {
    return null;
  }
  return (
    <div
      className={cn('flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2', className)}
      data-testid="settings-page-bar"
    >
      {start ? <div className="min-w-0 text-muted-foreground text-xs">{start}</div> : null}
      {actions ? (
        <div className="ml-auto flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </div>
  );
}

export function SettingsToolbar({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex min-w-0 flex-wrap items-center gap-2', className)}>{children}</div>
  );
}

export function SettingsSearch({
  value,
  onValueChange,
  placeholder,
  ariaLabel,
  className,
  testId,
}: {
  value: string;
  onValueChange: (value: string) => void;
  placeholder: string;
  ariaLabel: string;
  className?: string;
  testId?: string;
}) {
  return (
    <InputGroup className={cn('w-full sm:w-64', className)} data-testid={testId}>
      <InputGroupAddon>
        <SearchIcon />
      </InputGroupAddon>
      <InputGroupInput
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel}
        onChange={(event) => onValueChange(event.target.value)}
      />
      {value.length > 0 ? (
        <InputGroupAddon align="inline-end">
          <InputGroupButton
            size="icon-xs"
            aria-label="Clear search"
            onClick={() => onValueChange('')}
          >
            <XIcon />
          </InputGroupButton>
        </InputGroupAddon>
      ) : null}
    </InputGroup>
  );
}

export function SettingsFilterCount({ value }: { value: number }) {
  return <span className="font-mono text-[10px] text-muted-foreground tabular-nums">{value}</span>;
}

export function SettingsPanel({
  title,
  count,
  description,
  actions,
  className,
  testId,
  children,
}: {
  title?: string;
  count?: number;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
  testId?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={cn('flex min-w-0 flex-col overflow-hidden rounded-lg border', className)}
      data-testid={testId}
    >
      {title ? (
        <div className="flex min-w-0 flex-wrap items-start gap-2 border-b bg-muted/20 px-4 py-2.5">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <p className="flex min-w-0 items-baseline gap-2 font-medium text-sm">
              {title}
              {typeof count === 'number' ? (
                <span className="font-mono font-normal text-[11px] text-muted-foreground tabular-nums">
                  {count}
                </span>
              ) : null}
            </p>
            {description ? (
              <p className="text-muted-foreground text-xs leading-4">{description}</p>
            ) : null}
          </div>
          {actions ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}
