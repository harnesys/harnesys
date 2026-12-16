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
  open: Record<SidebarSearchSection, boolean>;
  setQuery: (section: SidebarSearchSection, query: string) => void;
  toggleOpen: (section: SidebarSearchSection) => void;
}

const DEFAULT_OPEN: Record<SidebarSearchSection, boolean> = {
  inbox: false,
  issues: false,
  projects: false,
  dashboards: false,
  git: false,
  terminal: false,
};

export const useSectionSearchStore = create<SectionSearchState>()(
  persist(
    (set) => ({
      queries: DEFAULT_QUERIES,
      open: DEFAULT_OPEN,
      setQuery: (section, query) =>
        set((state) => ({ queries: { ...state.queries, [section]: query } })),
      toggleOpen: (section) =>
        set((state) => {
          const visible = state.open[section] || isSearchableQuery(state.queries[section]);
          if (visible) {
            return {
              open: { ...state.open, [section]: false },
              queries: { ...state.queries, [section]: '' },
            };
          }
          return { open: { ...state.open, [section]: true } };
        }),
    }),
    {
      name: SIDEBAR_SECTION_SEARCH_STORAGE_KEY,
      partialize: (state) => ({ queries: state.queries }),
    },
  ),
);

export function isSectionSearchOpen(
  state: Pick<SectionSearchState, 'open' | 'queries'>,
  section: SidebarSearchSection,
): boolean {
  return state.open[section] || isSearchableQuery(state.queries[section]);
}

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
