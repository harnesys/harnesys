import { LayersIcon, PanelLeftCloseIcon, PlusIcon } from 'lucide-react';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { SIDEBAR_SELECTED_ROW } from '@/shared/ui/sidebar-row';
import type { EpicOption } from '../model/issue-hierarchy';

const ROW_CLASS = 'relative flex rounded-md transition-colors';
const ROW_SELECT_CLASS =
  'flex h-7 min-w-0 flex-1 items-center gap-1.5 pr-2 pl-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring';

export function EpicRail({
  epics,
  selectedId,
  onSelect,
  onCreateChild,
  archived,
  width,
  onCollapse,
}: {
  epics: EpicOption[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onCreateChild: (epic: EpicOption) => void;
  archived: boolean;
  width?: number;
  onCollapse: () => void;
}) {
  return (
    <aside
      aria-label="Epics"
      className={cn(
        'flex h-full min-h-0 shrink-0 flex-col overflow-hidden border-r bg-sidebar/25',
        width === undefined && 'w-full',
      )}
      style={width === undefined ? undefined : { width }}
      data-testid="epic-rail"
    >
      <div className="flex h-8 shrink-0 items-center gap-2 border-b px-3">
        <LayersIcon className="size-3.5 shrink-0 text-indigo-400" />
        <span className="font-medium text-foreground text-xs uppercase tracking-wider">Epics</span>
        <span className="rounded bg-muted px-1.5 py-0 font-mono text-[10px] text-muted-foreground">
          {epics.length}
        </span>
        <Button
          variant="ghost"
          size="icon-xs"
          className="ml-auto size-6 shrink-0 text-muted-foreground hover:text-foreground"
          title="Hide epics"
          aria-label="Hide epics"
          data-testid="epic-rail-collapse"
          onClick={onCollapse}
        >
          <PanelLeftCloseIcon className="size-3.5" />
        </Button>
      </div>
      <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto overflow-x-hidden p-2">
        <div
          className={cn(
            ROW_CLASS,
            selectedId === null ? SIDEBAR_SELECTED_ROW : 'hover:bg-sidebar-accent/70',
          )}
          data-selected={selectedId === null ? 'true' : 'false'}
        >
          <button
            type="button"
            className={ROW_SELECT_CLASS}
            data-testid="epic-rail-all"
            aria-pressed={selectedId === null}
            onClick={() => onSelect(null)}
          >
            <span className="min-w-0 flex-1 truncate text-[13px] text-sidebar-foreground/90 leading-4">
              All issues
            </span>
          </button>
        </div>
        {epics.map((epic) => {
          const selected = epic.id === selectedId;
          return (
            <div
              key={epic.id}
              className={cn(
                'group/epic',
                ROW_CLASS,
                selected ? SIDEBAR_SELECTED_ROW : 'hover:bg-sidebar-accent/70',
              )}
              data-selected={selected ? 'true' : 'false'}
            >
              <button
                type="button"
                className={cn(ROW_SELECT_CLASS, 'pr-8')}
                data-testid={`epic-rail-${epic.id}`}
                aria-pressed={selected}
                onClick={() => onSelect(selected ? null : epic.id)}
              >
                <LayersIcon className="size-3.5 shrink-0 text-indigo-500" />
                <span className="min-w-0 flex-1 truncate text-[13px] text-sidebar-foreground/90 leading-4">
                  {epic.title}
                </span>
                <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums leading-4">
                  {epic.count}
                </span>
              </button>
              <Button
                variant="ghost"
                size="icon-xs"
                className="absolute top-0.5 right-1 size-6 shrink-0 text-muted-foreground opacity-60 hover:text-foreground group-hover/epic:opacity-100"
                title="Add a story to this epic"
                data-testid={`epic-rail-create-${epic.id}`}
                disabled={archived}
                onClick={(event) => {
                  event.stopPropagation();
                  onCreateChild(epic);
                }}
              >
                <PlusIcon className="size-3.5" />
                <span className="sr-only">Add a story to {epic.title}</span>
              </Button>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
