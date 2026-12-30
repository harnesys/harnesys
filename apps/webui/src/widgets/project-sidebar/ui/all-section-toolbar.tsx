import { isSearchableQuery } from '@/shared/lib/searchable-query';
import { isSectionSearchOpen, useSectionSearchStore } from '../model/section-search.store';
import { SectionSearchInput } from './section-search';

export function AllSectionToolbar() {
  const query = useSectionSearchStore((state) => state.queries.threads);
  const open = useSectionSearchStore((state) => isSectionSearchOpen(state, 'threads'));
  const setQuery = useSectionSearchStore((state) => state.setQuery);
  if (!open && !isSearchableQuery(query)) {
    return null;
  }
  return (
    <SectionSearchInput
      section="threads"
      value={query}
      onValueChange={(value) => setQuery('threads', value)}
      label="Search threads"
      testId="all-search"
    />
  );
}
