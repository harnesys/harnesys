import {
  DropdownMenuGroup,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from '@/shared/ui/dropdown-menu';
import { useAllSection } from '../model/all-section.store';
import { ALL_FLAT_SORT_OPTIONS } from '../model/all-threads-view';

export function AllFlatSortOptions() {
  const flatSort = useAllSection((state) => state.flatSort);
  const setFlatSort = useAllSection((state) => state.setFlatSort);
  return (
    <DropdownMenuGroup>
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
  );
}
