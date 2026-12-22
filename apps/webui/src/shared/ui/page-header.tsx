import type { CSSProperties, ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';

interface PageHeaderProps {
  icon?: ReactNode;
  titlePrefix?: ReactNode;
  title: ReactNode;
  badge?: ReactNode;
  subtitle?: ReactNode;
  subtitleRow?: ReactNode;
  actions?: ReactNode;
  className?: string;
  nowrap?: boolean;
}

export function PageHeader({
  icon,
  titlePrefix,
  title,
  badge,
  subtitle,
  subtitleRow,
  actions,
  className,
  nowrap = false,
}: PageHeaderProps) {
  return (
    <header
      className={cn(
        'flex shrink-0 items-center gap-2.5 px-3 py-2',
        nowrap ? 'flex-nowrap' : 'flex-wrap md:flex-nowrap',
        className,
      )}
    >
      {icon}
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1.5">
          {titlePrefix}
          <span className="min-w-0 truncate font-medium text-sm leading-5">{title}</span>
          {badge}
        </div>
        {subtitleRow ??
          (subtitle ? (
            <div className="truncate text-[11px] text-muted-foreground leading-4">{subtitle}</div>
          ) : null)}
      </div>
      {actions ? (
        <div
          className={cn(
            'scrollbar-none flex min-w-0 items-center gap-1.5 overflow-x-auto [&>*]:shrink-0',
            nowrap ? 'shrink-0' : 'w-full shrink-0 md:w-auto md:overflow-visible',
          )}
        >
          {actions}
        </div>
      ) : null}
    </header>
  );
}

export function PageHeaderIcon({
  children,
  className,
  style,
}: {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <span
      className={cn(
        'flex size-7 shrink-0 items-center justify-center rounded-md bg-muted-foreground/10 text-muted-foreground',
        className,
      )}
      style={style}
    >
      {children}
    </span>
  );
}
