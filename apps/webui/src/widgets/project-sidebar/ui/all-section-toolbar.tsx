import { isSearchableQuery } from '@/shared/lib/searchable-query';
import { useAllSection } from '../model/all-section.store';
import { SectionSearchInput, SectionSearchMenuItem } from './section-search';

export function AllSectionToolbar() {
  const query = useAllSection((state) => state.query);
  const searchOpen = useAllSection((state) => state.searchOpen);
  const visible = searchOpen || isSearchableQuery(query);
  const setQuery = useAllSection((state) => state.setQuery);
  if (!visible) {
    return null;
  }
  return (
    <SectionSearchInput
      value={query}
      onValueChange={setQuery}
      label="Search threads"
      testId="all-search"
    />
  );
}

export function ThreadsSearchMenuItem() {
  const query = useAllSection((state) => state.query);
  const searchOpen = useAllSection((state) => state.searchOpen);
  const toggleSearchOpen = useAllSection((state) => state.toggleSearchOpen);
  return (
    <SectionSearchMenuItem
      open={searchOpen || isSearchableQuery(query)}
      hasQuery={query.length > 0}
      onToggle={toggleSearchOpen}
      section="threads"
    />
  );
}
