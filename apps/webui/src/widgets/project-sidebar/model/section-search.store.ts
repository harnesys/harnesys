import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { SIDEBAR_SECTION_SEARCH_STORAGE_KEY } from '@/shared/config/constants';
import { isSearchableQuery } from '@/shared/lib/searchable-query';
import type { SidebarSectionId } from '../ui/sections-meta';

export type SidebarSearchSection = Exclude<SidebarSectionId, 'threads' | 'automations'>;

type SearchQueries = Record<SidebarSearchSection, string>;

const DEFAULT_QUERIES: SearchQueries = {
  inbox: '',
  issues: '',
  projects: '',
  dashboards: '',
  git: '',
  terminal: '',
};

interface SectionSearchState {
  queries: SearchQueries;
  setQuery: (section: SidebarSearchSection, query: string) => void;
}

export const useSectionSearchStore = create<SectionSearchState>()(
  persist(
    (set) => ({
      queries: DEFAULT_QUERIES,
      setQuery: (section, query) =>
        set((state) => ({ queries: { ...state.queries, [section]: query } })),
    }),
    {
      name: SIDEBAR_SECTION_SEARCH_STORAGE_KEY,
      partialize: (state) => ({ queries: state.queries }),
    },
  ),
);

export function matchesSectionSearch(
  query: string,
  ...values: Array<string | null | undefined>
): boolean {
  if (!isSearchableQuery(query)) {
    return true;
  }
  const needle = query.trim().toLowerCase();
  return values.some((value) => (value ?? '').toLowerCase().includes(needle));
}
