import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';

interface CategoryLandingProps {
  children: ReactNode;
  className?: string;
  'data-testid'?: string;
}
export function CategoryLanding({
  children,
  className,
  'data-testid': testId,
}: CategoryLandingProps) {
  return (
    <div
      className={cn('relative h-full min-h-0 w-full overflow-y-auto overflow-x-hidden', className)}
      data-testid={testId}
    >
      <div className="relative flex min-h-full w-full max-w-full items-center justify-center px-4 py-5 sm:px-6 sm:py-10">
        <div className="relative w-full min-w-0 max-w-160">{children}</div>
      </div>
    </div>
  );
}
export function CategoryLandingEyebrow({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <span className="live-dot size-1.5 shrink-0 rounded-full bg-live" />
      <p className="font-medium font-mono text-[11px] text-live uppercase tracking-[0.2em]">
        {children}
      </p>
      <span className="ml-1 hidden h-px flex-1 bg-border/50 sm:block" aria-hidden />
      <span className="hidden font-mono text-[10px] text-muted-foreground/60 uppercase tracking-[0.14em] sm:block">
        Harnesys Desk
      </span>
    </div>
  );
}
export function CategoryLandingTitle({ children }: { children: ReactNode }) {
  return (
    <>
      <h1 className="mt-4 font-medium text-[1.7rem] leading-none tracking-tight">{children}</h1>
      <div className="mt-3 h-px w-16 bg-live/70" aria-hidden />
    </>
  );
}
export function CategoryLandingDescription({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <p className={cn('mt-3 line-clamp-2 text-muted-foreground text-sm leading-relaxed', className)}>
      {children}
    </p>
  );
}
export function CategoryLandingActions({ children }: { children: ReactNode }) {
  return <div className="grid gap-0.5 sm:grid-cols-2">{children}</div>;
}
export function CategoryLandingSectionLabel({
  children,
  icon,
  className,
}: {
  children: ReactNode;
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <p
      className={cn(
        'mb-2.5 flex items-center gap-1.5 font-mono text-[10px] text-muted-foreground uppercase tracking-[0.14em]',
        className,
      )}
    >
      {icon ? <span className="size-3 [&_svg]:size-3">{icon}</span> : null}
      {children}
    </p>
  );
}
const LANDING_ROW_CLASS =
  'group flex w-full items-start gap-2.5 rounded-lg border border-transparent px-2 py-2 text-left transition-colors hover:bg-card/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-live/15';
const LANDING_ROW_ICON_CLASS =
  'flex size-7 shrink-0 items-center justify-center rounded-md bg-muted/70 text-muted-foreground transition-colors [&_svg]:size-3.5 group-hover:bg-[color-mix(in_oklab,var(--live)_14%,transparent)] group-hover:text-live';
interface ActionCardProps {
  icon: ReactNode;
  title: string;
  description: string;
  onClick: () => void;
}
export function CategoryLandingActionCard({ icon, title, description, onClick }: ActionCardProps) {
  return (
    <button type="button" onClick={onClick} className={LANDING_ROW_CLASS}>
      <span className={LANDING_ROW_ICON_CLASS}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm leading-4 transition-colors group-hover:text-live">
          {title}
        </span>
        <span className="block truncate text-[11px] text-muted-foreground leading-4">
          {description}
        </span>
      </span>
    </button>
  );
}
export function CategoryLandingList({ children }: { children: ReactNode }) {
  return <ul className="flex flex-col gap-0.5">{children}</ul>;
}
interface ListItemProps {
  icon: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  status?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  'data-testid'?: string;
  onClick: () => void;
}
export function CategoryLandingListItem({
  icon,
  title,
  subtitle,
  status,
  children,
  actions,
  'data-testid': testId,
  onClick,
}: ListItemProps) {
  return (
    <li className="group relative">
      <button
        type="button"
        onClick={onClick}
        data-testid={testId}
        className={cn(LANDING_ROW_CLASS, actions ? 'pr-14' : null)}
      >
        <span className={LANDING_ROW_ICON_CLASS}>{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm leading-4 transition-colors group-hover:text-live">
            {title}
          </span>
          {subtitle ? (
            <span className="block truncate font-mono text-[11px] text-muted-foreground leading-4">
              {subtitle}
            </span>
          ) : null}
          {children}
        </span>
        {status ? (
          <span className="shrink-0 font-mono text-[10px] leading-none">{status}</span>
        ) : null}
      </button>
      {actions ? (
        <div className="absolute top-1 right-1.5 flex items-center gap-0.5 text-muted-foreground opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
          {actions}
        </div>
      ) : null}
    </li>
  );
}
