import { ArrowUpDownIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { useAllSection } from '../model/all-section.store';
import { ALL_FLAT_SORT_OPTIONS } from '../model/all-threads-view';

export function AllFlatSortMenu() {
  const displayMode = useAllSection((state) => state.displayMode);
  const flatSort = useAllSection((state) => state.flatSort);
  const setFlatSort = useAllSection((state) => state.setFlatSort);
  if (displayMode !== 'flat') {
    return null;
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            title="Sort threads"
            aria-label="Sort threads"
            data-testid="all-flat-sort"
          />
        }
      >
        <ArrowUpDownIcon className="size-3.5 text-sidebar-foreground/50 group-hover/button:text-sidebar-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-40">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Sort by</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={flatSort}
            onValueChange={(value) => {
              if (value === 'time' || value === 'agent') {
                setFlatSort(value);
              }
            }}
          >
            {ALL_FLAT_SORT_OPTIONS.map((option) => (
              <DropdownMenuRadioItem
                key={option.id}
                value={option.id}
                data-testid={`all-flat-sort-${option.id}`}
              >
                {option.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
