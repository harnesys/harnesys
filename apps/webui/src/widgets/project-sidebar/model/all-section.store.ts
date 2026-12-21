import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { ALL_SECTION_STORAGE_KEY } from '@/shared/config/constants';
import {
  ALL_SCOPE_ORG,
  ALL_THREAD_KINDS,
  type AllFlatSort,
  type AllThreadKind,
  type AllView,
  DEFAULT_DISPLAY_MODES,
  DEFAULT_HIDDEN_KINDS,
  DISPLAY_OPTIONS_BY_KIND,
  type DisplayModes,
  type FoldableThreadKind,
  type ThreadsDisplayMode,
} from './all-threads-view';

export interface AllSectionState {
  unitScopes: string[];
  views: AllView[];
  query: string;
  searchOpen: boolean;
  toggleSearchOpen: () => void;
  kindOrder: AllThreadKind[];
  hiddenKinds: AllThreadKind[];
  showArchived: boolean;
  collapsedKinds: AllThreadKind[];
  archivedCollapsedKinds: AllThreadKind[];
  expandedAgents: string[];
  expandedIssues: string[];
  displayModes: DisplayModes;
  archivedDisplayModes: DisplayModes;
  flatSort: AllFlatSort;
  toggleUnitScope: (scope: string) => void;
  toggleView: (view: AllView) => void;
  setQuery: (query: string) => void;
  toggleKindHidden: (kind: AllThreadKind) => void;
  toggleShowArchived: () => void;
  toggleKindCollapsed: (kind: AllThreadKind) => void;
  toggleArchivedKindCollapsed: (kind: AllThreadKind) => void;
  toggleAgentExpanded: (key: string) => void;
  toggleIssueExpanded: (key: string) => void;
  setDisplayMode: (kind: FoldableThreadKind, mode: ThreadsDisplayMode) => void;
  setArchivedDisplayMode: (kind: FoldableThreadKind, mode: ThreadsDisplayMode) => void;
  setFlatSort: (sort: AllFlatSort) => void;
  reorderKind: (kind: AllThreadKind, target: AllThreadKind) => void;
  resetFilters: () => void;
  resetSections: () => void;
}

const FILTER_DEFAULTS = {
  unitScopes: [ALL_SCOPE_ORG],
  views: ['all'] as AllView[],
  query: '',
  showArchived: false,
};

const SECTION_DEFAULTS = {
  kindOrder: [...ALL_THREAD_KINDS],
  hiddenKinds: [...DEFAULT_HIDDEN_KINDS] as AllThreadKind[],
  collapsedKinds: [] as AllThreadKind[],
  archivedCollapsedKinds: [] as AllThreadKind[],
  expandedAgents: [] as string[],
  expandedIssues: [] as string[],
  displayModes: { ...DEFAULT_DISPLAY_MODES },
  archivedDisplayModes: { ...DEFAULT_DISPLAY_MODES },
  flatSort: 'time' as AllFlatSort,
};

function normalizeDisplayModes(
  stored: Partial<Record<FoldableThreadKind, string>> | undefined,
  legacy: string | undefined,
): DisplayModes {
  const legacyMode = legacy === 'fold' ? 'agent' : legacy;
  return {
    agents: normalizeDisplayMode('agents', stored?.agents ?? legacyMode),
    evals: normalizeDisplayMode('evals', stored?.evals ?? legacyMode),
    issues: normalizeDisplayMode('issues', stored?.issues ?? legacyMode),
    runs: normalizeDisplayMode('runs', stored?.runs ?? legacyMode),
  };
}

function normalizeDisplayMode(
  kind: FoldableThreadKind,
  value: string | undefined,
): ThreadsDisplayMode {
  return (
    DISPLAY_OPTIONS_BY_KIND[kind].find((option) => option.id === value)?.id ??
    DEFAULT_DISPLAY_MODES[kind]
  );
}

export const useAllSection = create<AllSectionState>()(
  persist(
    (set) => ({
      ...FILTER_DEFAULTS,
      ...SECTION_DEFAULTS,
      searchOpen: false,
      toggleSearchOpen: () =>
        set((state) =>
          state.searchOpen || state.query.length > 0
            ? { searchOpen: false, query: '' }
            : { searchOpen: true },
        ),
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
      toggleShowArchived: () => set((state) => ({ showArchived: !state.showArchived })),
      toggleKindCollapsed: (kind) =>
        set((state) => ({
          collapsedKinds: state.collapsedKinds.includes(kind)
            ? state.collapsedKinds.filter((item) => item !== kind)
            : [...state.collapsedKinds, kind],
        })),
      toggleArchivedKindCollapsed: (kind) =>
        set((state) => ({
          archivedCollapsedKinds: state.archivedCollapsedKinds.includes(kind)
            ? state.archivedCollapsedKinds.filter((item) => item !== kind)
            : [...state.archivedCollapsedKinds, kind],
        })),
      toggleAgentExpanded: (key) =>
        set((state) => ({
          expandedAgents: state.expandedAgents.includes(key)
            ? state.expandedAgents.filter((item) => item !== key)
            : [...state.expandedAgents, key],
        })),
      toggleIssueExpanded: (key) =>
        set((state) => ({
          expandedIssues: state.expandedIssues.includes(key)
            ? state.expandedIssues.filter((item) => item !== key)
            : [...state.expandedIssues, key],
        })),
      setDisplayMode: (kind, mode) =>
        set((state) => ({ displayModes: { ...state.displayModes, [kind]: mode } })),
      setArchivedDisplayMode: (kind, mode) =>
        set((state) => ({
          archivedDisplayModes: { ...state.archivedDisplayModes, [kind]: mode },
        })),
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
          hiddenKinds: [...SECTION_DEFAULTS.hiddenKinds],
          collapsedKinds: [],
          archivedCollapsedKinds: [],
          expandedAgents: [],
          expandedIssues: [],
          archivedDisplayModes: { ...DEFAULT_DISPLAY_MODES },
        }),
    }),
    {
      name: ALL_SECTION_STORAGE_KEY,
      version: 15,
      migrate: (persisted) => migrateAllSectionState(persisted),
      partialize: (state) => ({
        unitScopes: state.unitScopes,
        views: state.views,
        query: state.query,
        kindOrder: state.kindOrder,
        hiddenKinds: state.hiddenKinds,
        showArchived: state.showArchived,
        collapsedKinds: state.collapsedKinds,
        archivedCollapsedKinds: state.archivedCollapsedKinds,
        expandedAgents: state.expandedAgents,
        expandedIssues: state.expandedIssues,
        displayModes: state.displayModes,
        archivedDisplayModes: state.archivedDisplayModes,
        flatSort: state.flatSort,
      }),
    },
  ),
);

export function migrateAllSectionState(persisted: unknown): AllSectionState {
  const state = (persisted ?? {}) as Partial<AllSectionState> & {
    unitScope?: string;
    view?: AllView;
    displayMode?: string;
    displayModes?: Partial<Record<FoldableThreadKind, string>>;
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
  const storedOrder = Array.isArray(state.kindOrder)
    ? state.kindOrder.filter((kind): kind is AllThreadKind => ALL_THREAD_KINDS.includes(kind))
    : [];
  const kindOrder = [
    ...storedOrder,
    ...ALL_THREAD_KINDS.filter((kind) => !storedOrder.includes(kind)),
  ];
  const storedHidden = Array.isArray(state.hiddenKinds)
    ? state.hiddenKinds.filter((kind): kind is AllThreadKind => ALL_THREAD_KINDS.includes(kind))
    : [];
  const hiddenKinds = storedHidden.includes('workflows')
    ? storedHidden
    : [...storedHidden, 'workflows' as const];
  const { displayMode: _legacyMode, ...rest } = state;
  return {
    ...rest,
    unitScopes,
    views,
    kindOrder,
    hiddenKinds,
    displayModes: normalizeDisplayModes(state.displayModes, state.displayMode),
    archivedDisplayModes: normalizeDisplayModes(state.archivedDisplayModes, undefined),
    flatSort: state.flatSort ?? 'time',
    expandedIssues: state.expandedIssues ?? [],
    expandedAgents: state.expandedAgents ?? [],
    archivedCollapsedKinds: Array.isArray(state.archivedCollapsedKinds)
      ? state.archivedCollapsedKinds
      : [],
    showArchived: state.showArchived === true,
  } as AllSectionState;
}
