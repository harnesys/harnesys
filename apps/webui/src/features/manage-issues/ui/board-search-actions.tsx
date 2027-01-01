import { FilterIcon } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import { BoardSearchInput } from './board-search';

export function BoardSearchFilterActions({
  searchValue,
  onSearchChange,
  searchClassName,
  filterCount,
  filterContent,
  className,
  leadingDivider = false,
}: {
  searchValue: string;
  onSearchChange: (value: string) => void;
  searchClassName?: string;
  filterCount: number;
  filterContent: ReactNode;
  className?: string;
  leadingDivider?: boolean;
}) {
  const [filterOpen, setFilterOpen] = useState(false);
  const filterLabel = `Filter${filterCount > 0 ? ` (${filterCount})` : ''}`;
  return (
    <div className={cn('flex items-center gap-1.5', className)}>
      {leadingDivider ? (
        <span
          aria-hidden="true"
          data-testid="board-search-divider"
          className="h-4 w-px bg-border"
        />
      ) : null}
      <BoardSearchInput value={searchValue} onChange={onSearchChange} className={searchClassName} />
      <Popover open={filterOpen} onOpenChange={setFilterOpen}>
        <PopoverTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              title={filterLabel}
              aria-label={filterLabel}
              data-testid="issue-filter-open"
              className={cn(
                'relative text-muted-foreground',
                filterCount > 0 && 'bg-muted text-foreground',
              )}
            >
              <FilterIcon />
              {filterCount > 0 ? (
                <span className="absolute top-1 right-1 size-1.5 rounded-full bg-status-warn" />
              ) : null}
            </Button>
          }
        />
        <PopoverContent align="end" sideOffset={4} className="w-72 p-2">
          <div className="flex max-h-[min(70vh,32rem)] flex-col gap-2 overflow-y-auto">
            <div className="flex items-center justify-between gap-2 px-1.5">
              <span className="font-medium text-sm">Filters</span>
              <Button type="button" variant="ghost" size="xs" onClick={() => setFilterOpen(false)}>
                Done
              </Button>
            </div>
            {filterContent}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
