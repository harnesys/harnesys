import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { SIDEBAR_SECTION_SEARCH_STORAGE_KEY } from '@/shared/config/constants';
import { isSearchableQuery } from '@/shared/lib/searchable-query';
import type { SidebarSectionId } from '../ui/sections-meta';

export type SidebarSearchSection = SidebarSectionId;

type SearchQueries = Record<SidebarSearchSection, string>;

const DEFAULT_QUERIES: SearchQueries = {
  inbox: '',
  threads: '',
  issues: '',
  feeds: '',
  projects: '',
  dashboards: '',
  evals: '',
  workflows: '',
  automations: '',
  git: '',
  terminal: '',
};

interface SectionSearchState {
  queries: SearchQueries;
  open: Record<SidebarSearchSection, boolean>;
  /** Ephemeral request to focus a section search input after an explicit open. */
  pendingFocus: SidebarSearchSection | null;
  setQuery: (section: SidebarSearchSection, query: string) => void;
  toggleOpen: (section: SidebarSearchSection) => void;
  clearFocusRequest: (section: SidebarSearchSection) => void;
}

const DEFAULT_OPEN: Record<SidebarSearchSection, boolean> = {
  inbox: false,
  threads: false,
  issues: false,
  feeds: false,
  projects: false,
  dashboards: false,
  evals: false,
  workflows: false,
  automations: false,
  git: false,
  terminal: false,
};

export const useSectionSearchStore = create<SectionSearchState>()(
  persist(
    (set) => ({
      queries: DEFAULT_QUERIES,
      open: DEFAULT_OPEN,
      pendingFocus: null,
      setQuery: (section, query) =>
        set((state) => ({ queries: { ...state.queries, [section]: query } })),
      toggleOpen: (section) =>
        set((state) => {
          const isOpen = state.open?.[section] ?? false;
          const query = state.queries?.[section] ?? '';
          const visible = isOpen || isSearchableQuery(query);
          if (visible) {
            return {
              open: { ...DEFAULT_OPEN, ...state.open, [section]: false },
              queries: { ...DEFAULT_QUERIES, ...state.queries, [section]: '' },
              pendingFocus: state.pendingFocus === section ? null : state.pendingFocus,
            };
          }
          return {
            open: { ...DEFAULT_OPEN, ...state.open, [section]: true },
            pendingFocus: section,
          };
        }),
      clearFocusRequest: (section) =>
        set((state) =>
          state.pendingFocus === section
            ? { pendingFocus: null }
            : { pendingFocus: state.pendingFocus },
        ),
    }),
    {
      name: SIDEBAR_SECTION_SEARCH_STORAGE_KEY,
      partialize: (state) => ({ queries: state.queries }),
      merge: (persistedState, currentState) => {
        const persisted = (persistedState ?? {}) as Partial<SectionSearchState>;
        return {
          ...currentState,
          ...persisted,
          queries: {
            ...DEFAULT_QUERIES,
            ...(persisted.queries ?? {}),
          },
          open: {
            ...DEFAULT_OPEN,
            ...(persisted.open ?? {}),
          },
          pendingFocus: null,
        };
      },
    },
  ),
);

export function isSectionSearchOpen(
  state: Partial<Pick<SectionSearchState, 'open' | 'queries'>> | null | undefined,
  section: SidebarSearchSection,
): boolean {
  return (state?.open?.[section] ?? false) || isSearchableQuery(state?.queries?.[section]);
}

export function matchesSectionSearch(
  query: string | null | undefined,
  ...values: Array<string | null | undefined>
): boolean {
  if (!isSearchableQuery(query)) {
    return true;
  }
  const needle = (query ?? '').trim().toLowerCase();
  return values.some((value) => (value ?? '').toLowerCase().includes(needle));
}
