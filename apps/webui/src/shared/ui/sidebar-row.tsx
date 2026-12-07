import type { ComponentProps, CSSProperties, ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';

const ICON_SLOT = 'flex size-4 shrink-0 items-center justify-center [&>svg]:size-3.5';

export const SIDEBAR_ROW_HEIGHT = 28;
export const SIDEBAR_FILE_ROW_HEIGHT = 26;
export const SIDEBAR_ROW_INDENT = 16;

export const SIDEBAR_SELECTED_ROW = 'bg-sidebar-accent/70';

export function SidebarSelectedBar() {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute inset-y-1 left-0 w-0.5 rounded-full bg-sidebar-foreground/60"
    />
  );
}

interface SidebarRowProps extends Omit<ComponentProps<'button'>, 'className' | 'children'> {
  leading?: ReactNode;
  trailing?: ReactNode;
  actions?: ReactNode;
  selected?: boolean;
  variant?: 'line' | 'card';
  height?: number;
  depth?: number;
  testId?: string;
  className?: string;
  children?: ReactNode;
}

export function SidebarRow({
  leading,
  trailing,
  actions,
  selected = false,
  variant = 'line',
  height = SIDEBAR_ROW_HEIGHT,
  depth = 0,
  testId,
  className,
  children,
  ...buttonProps
}: SidebarRowProps) {
  const sizeStyle: CSSProperties = variant === 'line' ? { height } : {};
  const indentStyle: CSSProperties =
    depth > 0 ? { paddingLeft: depth * SIDEBAR_ROW_INDENT + 6 } : {};
  return (
    <div
      className={cn(
        'group/row relative flex rounded-md pl-1 transition-colors',
        selected
          ? `${SIDEBAR_SELECTED_ROW} text-sidebar-accent-foreground`
          : 'hover:bg-sidebar-accent/70',
        className,
      )}
      data-testid={testId}
      data-selected={selected ? 'true' : 'false'}
    >
      {selected ? <SidebarSelectedBar /> : null}
      <button
        type="button"
        className={cn(
          'flex min-w-0 flex-1 items-center gap-1.5 pr-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring',
          variant === 'card' && 'items-start py-1.5',
        )}
        style={{ ...sizeStyle, ...indentStyle }}
        {...buttonProps}
      >
        {leading ? <span className={ICON_SLOT}>{leading}</span> : null}
        <span className={cn('min-w-0 flex-1', variant === 'card' && 'flex flex-col')}>
          {children}
        </span>
        {trailing ? (
          <span
            className={cn(
              'grid shrink-0 grid-cols-[1fr] text-[11px] text-muted-foreground tabular-nums leading-4',
              actions && 'transition-[grid-template-columns] group-hover/row:grid-cols-[0fr]',
            )}
          >
            <span
              className={cn(
                'flex min-w-0 items-center justify-end gap-1 overflow-hidden',
                actions && 'transition-opacity group-hover/row:opacity-0',
              )}
            >
              {trailing}
            </span>
          </span>
        ) : null}
      </button>
      {actions ? (
        <div className="grid shrink-0 grid-cols-[0fr] transition-[grid-template-columns] group-hover/row:grid-cols-[1fr] has-[:focus-visible]:grid-cols-[1fr]">
          <div className="overflow-hidden">
            <div
              className={cn(
                'flex h-full gap-0.5 pr-1 opacity-0 transition-opacity group-hover/row:opacity-100 has-[:focus-visible]:opacity-100',
                variant === 'card' ? 'items-start pt-1' : 'items-center',
              )}
            >
              {actions}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function SidebarRowTitle({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn('block truncate text-[13px] text-sidebar-foreground/90 leading-4', className)}
    >
      {children}
    </span>
  );
}

export function SidebarRowMeta({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        'block truncate text-[11px] text-muted-foreground tabular-nums leading-4',
        className,
      )}
    >
      {children}
    </span>
  );
}
