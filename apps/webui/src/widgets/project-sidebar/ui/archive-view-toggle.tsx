import { ArchiveIcon, ListIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';
import { useArchiveView } from '../model/archive-view.store';

export function ArchiveViewToggle({
  className,
  iconOnly = false,
  stacked = false,
}: {
  className?: string;
  iconOnly?: boolean;
  stacked?: boolean;
}) {
  const view = useArchiveView((state) => state.view);
  const toggle = useArchiveView((state) => state.toggle);
  const archived = view === 'archived';
  const title = archived
    ? 'Archived / List — showing archived; switch to list'
    : 'Archived / List — showing list; switch to archived';
  return (
    <button
      type="button"
      role="switch"
      aria-checked={archived}
      aria-label="Archived / List"
      title={title}
      data-testid="sidebar-archive-toggle"
      data-view={view}
      onClick={toggle}
      className={cn(
        'inline-flex h-8 shrink-0 cursor-pointer items-center rounded-md border border-sidebar-border/60 bg-sidebar-accent/30 p-0.5 text-muted-foreground text-xs outline-none transition-colors hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-sidebar-ring',
        stacked ? 'w-full flex-col gap-0.5' : 'w-full gap-0.5',
        'group-data-[collapsible=icon]:size-8 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:p-0',
        iconOnly && 'size-8 w-auto justify-center p-0',
        className,
      )}
    >
      {iconOnly ? (
        <span
          className={cn(
            'inline-flex size-7 items-center justify-center rounded',
            archived && 'bg-sidebar-accent text-sidebar-foreground',
          )}
        >
          {archived ? (
            <ArchiveIcon className="size-4 shrink-0" aria-hidden />
          ) : (
            <ListIcon className="size-4 shrink-0" aria-hidden />
          )}
        </span>
      ) : (
        <>
          <ToggleLabel
            active={!archived}
            icon={<ListIcon className="size-3 shrink-0" aria-hidden />}
            label="List"
            className="group-data-[collapsible=icon]:hidden"
            stacked={stacked}
          />
          <ToggleLabel
            active={archived}
            icon={<ArchiveIcon className="size-3 shrink-0" aria-hidden />}
            label="Archived"
            className="group-data-[collapsible=icon]:hidden"
            stacked={stacked}
          />
          <span className="hidden size-7 items-center justify-center rounded group-data-[collapsible=icon]:inline-flex">
            {archived ? (
              <ArchiveIcon className="size-4 shrink-0" aria-hidden />
            ) : (
              <ListIcon className="size-4 shrink-0" aria-hidden />
            )}
          </span>
        </>
      )}
    </button>
  );
}

function ToggleLabel({
  active,
  icon,
  label,
  className,
  stacked,
}: {
  active: boolean;
  icon: ReactNode;
  label: string;
  className?: string;
  stacked: boolean;
}) {
  return (
    <span
      className={cn(
        'inline-flex min-w-0 items-center justify-center rounded px-1.5 py-1 text-[11px] transition-colors',
        stacked ? 'w-full gap-1 px-1 py-0.5 text-[10px]' : 'flex-1 gap-1',
        active
          ? 'bg-sidebar-accent font-medium text-sidebar-foreground shadow-sm'
          : 'text-sidebar-foreground/60',
        className,
      )}
    >
      {icon}
      <span className="truncate">{label}</span>
    </span>
  );
}
