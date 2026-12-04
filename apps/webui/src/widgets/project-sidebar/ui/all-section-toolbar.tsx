import { Input } from '@/shared/ui/input';
import { useAllSection } from '../model/all-section.store';

export function AllSectionToolbar() {
  const query = useAllSection((state) => state.query);
  const setQuery = useAllSection((state) => state.setQuery);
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
    </div>
  );
}
