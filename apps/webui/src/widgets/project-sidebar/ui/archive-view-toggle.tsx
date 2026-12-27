import { ArchiveIcon, ListIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';
import { SEGMENTED_ACTIVE_CLASS, SEGMENTED_TRACK_CLASS } from '@/shared/ui/tabs';
import {
  type SidebarArchiveSection,
  useArchiveView,
  useArchiveViewStore,
} from '../model/archive-view.store';

const TRACK_CLASS = `inline-flex shrink-0 cursor-pointer items-center ${SEGMENTED_TRACK_CLASS} p-[3px] text-muted-foreground text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-sidebar-ring`;

const ACTIVE_SEGMENT_CLASS = SEGMENTED_ACTIVE_CLASS;

export function ArchiveViewToggle({
  section,
  className,
  iconOnly = false,
  stacked = false,
}: {
  section: SidebarArchiveSection;
  className?: string;
  iconOnly?: boolean;
  stacked?: boolean;
}) {
  const view = useArchiveView(section);
  const toggle = useArchiveViewStore((state) => state.toggle);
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
      data-section={section}
      data-view={view}
      onClick={() => toggle(section)}
      className={cn(
        TRACK_CLASS,
        stacked ? 'w-full flex-col gap-0.5' : 'h-8 w-full gap-0.5',
        'group-data-[collapsible=icon]:size-8 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:p-[2px]',
        iconOnly && 'size-8 w-auto justify-center',
        className,
      )}
    >
      {iconOnly ? (
        <span
          className={cn(
            'inline-flex size-full items-center justify-center rounded-md',
            archived && ACTIVE_SEGMENT_CLASS,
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
            icon={<ListIcon className="size-3.5 shrink-0" aria-hidden />}
            label="List"
            className="group-data-[collapsible=icon]:hidden"
            stacked={stacked}
          />
          <ToggleLabel
            active={archived}
            icon={<ArchiveIcon className="size-3.5 shrink-0" aria-hidden />}
            label="Archived"
            className="group-data-[collapsible=icon]:hidden"
            stacked={stacked}
          />
          <span
            className={cn(
              'hidden size-full items-center justify-center rounded-md group-data-[collapsible=icon]:inline-flex',
              ACTIVE_SEGMENT_CLASS,
            )}
          >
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
        'inline-flex min-w-0 items-center justify-center rounded-md border border-transparent px-2 text-sm transition-all',
        stacked ? 'w-full gap-1 px-1 py-0.5 text-xs' : 'h-full flex-1 gap-1.5',
        active
          ? ACTIVE_SEGMENT_CLASS
          : 'text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground',
        className,
      )}
    >
      {icon}
      <span className="truncate">{label}</span>
    </span>
  );
}
