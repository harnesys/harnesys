import { ChevronRightIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';
import { UnreadDot } from './unread-dot';

export function SidebarGroupHeader({
  expanded,
  onToggle,
  icon,
  label,
  count,
  unread = false,
  meta,
  toggleTestId,
  actions,
}: {
  expanded: boolean;
  onToggle: () => void;
  icon?: ReactNode;
  label: ReactNode;
  count?: number;
  unread?: boolean;
  meta?: ReactNode;
  toggleTestId?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-center gap-0.5 rounded-md pr-1 text-muted-foreground/80 transition-colors hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground">
      <button
        type="button"
        className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
        aria-expanded={expanded}
        data-testid={toggleTestId}
        onClick={onToggle}
      >
        <ChevronRightIcon
          className={cn(
            'size-3.5 shrink-0 text-muted-foreground transition-transform',
            expanded && 'rotate-90',
          )}
        />
        {icon ? (
          <span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground/70 [&>img]:size-3.5 [&>svg]:size-3.5">
            {icon}
          </span>
        ) : null}
        <span className="min-w-0 truncate font-semibold text-[10px] uppercase tracking-[0.08em]">
          {label}
        </span>
        {unread ? <UnreadDot /> : null}
        {typeof count === 'number' ? (
          <span className="shrink-0 font-mono text-[10px] text-muted-foreground/50">{count}</span>
        ) : null}
        {meta ? <span className="ml-auto flex shrink-0 items-center gap-1">{meta}</span> : null}
      </button>
      {actions ? <span className="flex shrink-0 items-center gap-0.5">{actions}</span> : null}
    </div>
  );
}
