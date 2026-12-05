import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { ALL_SECTION_STORAGE_KEY } from '@/shared/config/constants';
import {
  ALL_SCOPE_ORG,
  ALL_THREAD_KINDS,
  type AllFlatSort,
  type AllThreadKind,
  type AllView,
} from './all-threads-view';

export type ThreadsDisplayMode = 'fold' | 'flat';

interface AllSectionState {
  unitScopes: string[];
  views: AllView[];
  query: string;
  kindOrder: AllThreadKind[];
  hiddenKinds: AllThreadKind[];
  collapsedKinds: AllThreadKind[];
  expandedAgents: string[];
  displayMode: ThreadsDisplayMode;
  flatSort: AllFlatSort;
  toggleUnitScope: (scope: string) => void;
  toggleView: (view: AllView) => void;
  setQuery: (query: string) => void;
  toggleKindHidden: (kind: AllThreadKind) => void;
  toggleKindCollapsed: (kind: AllThreadKind) => void;
  toggleAgentExpanded: (key: string) => void;
  toggleDisplayMode: () => void;
  setFlatSort: (sort: AllFlatSort) => void;
  reorderKind: (kind: AllThreadKind, target: AllThreadKind) => void;
  resetFilters: () => void;
  resetSections: () => void;
}

const FILTER_DEFAULTS = {
  unitScopes: [ALL_SCOPE_ORG],
  views: ['all'] as AllView[],
  query: '',
};

const SECTION_DEFAULTS = {
  kindOrder: [...ALL_THREAD_KINDS],
  hiddenKinds: [] as AllThreadKind[],
  collapsedKinds: [] as AllThreadKind[],
  expandedAgents: [] as string[],
  displayMode: 'fold' as ThreadsDisplayMode,
  flatSort: 'time' as AllFlatSort,
};

export const useAllSection = create<AllSectionState>()(
  persist(
    (set) => ({
      ...FILTER_DEFAULTS,
      ...SECTION_DEFAULTS,
      toggleUnitScope: (scope) =>
        set((state) => {
          if (scope === ALL_SCOPE_ORG) {
            return { unitScopes: [ALL_SCOPE_ORG] };
          }
          const current = state.unitScopes.filter((item) => item !== ALL_SCOPE_ORG);
          const next = current.includes(scope)
            ? current.filter((item) => item !== scope)
            : [...current, scope];
          return { unitScopes: next.length > 0 ? next : [ALL_SCOPE_ORG] };
        }),
      toggleView: (view) =>
        set((state) => {
          if (view === 'all') {
            return { views: ['all'] };
          }
          const current = state.views.filter((item) => item !== 'all');
          const next = current.includes(view)
            ? current.filter((item) => item !== view)
            : [...current, view];
          return { views: next.length > 0 ? next : ['all'] };
        }),
      setQuery: (query) => set({ query }),
      toggleKindHidden: (kind) =>
        set((state) => ({
          hiddenKinds: state.hiddenKinds.includes(kind)
            ? state.hiddenKinds.filter((item) => item !== kind)
            : [...state.hiddenKinds, kind],
        })),
      toggleKindCollapsed: (kind) =>
        set((state) => ({
          collapsedKinds: state.collapsedKinds.includes(kind)
            ? state.collapsedKinds.filter((item) => item !== kind)
            : [...state.collapsedKinds, kind],
        })),
      toggleAgentExpanded: (key) =>
        set((state) => ({
          expandedAgents: state.expandedAgents.includes(key)
            ? state.expandedAgents.filter((item) => item !== key)
            : [...state.expandedAgents, key],
        })),
      toggleDisplayMode: () =>
        set((state) => ({ displayMode: state.displayMode === 'fold' ? 'flat' : 'fold' })),
      setFlatSort: (sort) => set({ flatSort: sort }),
      reorderKind: (kind, target) =>
        set((state) => {
          const from = state.kindOrder.indexOf(kind);
          const to = state.kindOrder.indexOf(target);
          if (from < 0 || to < 0 || from === to) {
            return state;
          }
          const kindOrder = [...state.kindOrder];
          kindOrder.splice(from, 1);
          kindOrder.splice(to, 0, kind);
          return { kindOrder };
        }),
      resetFilters: () => set({ ...FILTER_DEFAULTS }),
      resetSections: () =>
        set({
          kindOrder: [...SECTION_DEFAULTS.kindOrder],
          hiddenKinds: [],
          collapsedKinds: [],
          expandedAgents: [],
        }),
    }),
    {
      name: ALL_SECTION_STORAGE_KEY,
      version: 8,
      migrate: (persisted) => {
        const state = (persisted ?? {}) as Partial<AllSectionState> & {
          unitScope?: string;
          view?: AllView;
        };
        const unitScopes: string[] = [ALL_SCOPE_ORG];
        if (Array.isArray(state.unitScopes)) {
          unitScopes.splice(0, unitScopes.length, ...state.unitScopes);
        } else if (state.unitScope) {
          unitScopes.splice(0, unitScopes.length, state.unitScope);
        }
        const views: AllView[] = ['all'];
        if (Array.isArray(state.views)) {
          views.splice(0, views.length, ...state.views);
        } else if (state.view) {
          views.splice(0, views.length, state.view);
        }
        return {
          ...state,
          unitScopes,
          views,
          displayMode: state.displayMode ?? 'fold',
          flatSort: state.flatSort ?? 'time',
        } as AllSectionState;
      },
      partialize: (state) => ({
        unitScopes: state.unitScopes,
        views: state.views,
        query: state.query,
        kindOrder: state.kindOrder,
        hiddenKinds: state.hiddenKinds,
        collapsedKinds: state.collapsedKinds,
        expandedAgents: state.expandedAgents,
        displayMode: state.displayMode,
        flatSort: state.flatSort,
      }),
    },
  ),
);
