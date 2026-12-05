import { Input } from '@/shared/ui/input';
import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group';
import { useAllSection } from '../model/all-section.store';
import { ALL_FLAT_SORT_OPTIONS, type AllFlatSort } from '../model/all-threads-view';

export function AllSectionToolbar() {
  const query = useAllSection((state) => state.query);
  const setQuery = useAllSection((state) => state.setQuery);
  const displayMode = useAllSection((state) => state.displayMode);
  const flatSort = useAllSection((state) => state.flatSort);
  const setFlatSort = useAllSection((state) => state.setFlatSort);
  return (
    <div
      className="sticky top-0 z-10 flex flex-col gap-1.5 bg-sidebar px-1 pt-1 pb-1.5"
      data-testid="all-toolbar"
    >
      <Input
        className="min-w-0 flex-1 px-2 text-xs"
        placeholder="Search"
        aria-label="Search threads"
        data-testid="all-search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {displayMode === 'flat' ? (
        <ToggleGroup
          aria-label="Sort threads"
          variant="segment"
          size="sm"
          className="self-start"
          data-testid="all-flat-sort"
          value={[flatSort]}
          onValueChange={(value) => {
            const next = value[0];
            if (next === 'time' || next === 'agent') {
              setFlatSort(next as AllFlatSort);
            }
          }}
        >
          {ALL_FLAT_SORT_OPTIONS.map((option) => (
            <ToggleGroupItem key={option.id} value={option.id} className="text-[11px]">
              {option.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      ) : null}
    </div>
  );
}
