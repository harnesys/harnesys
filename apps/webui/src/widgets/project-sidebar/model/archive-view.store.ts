import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { SIDEBAR_ARCHIVE_VIEW_STORAGE_KEY } from '@/shared/config/constants';

export type SidebarArchiveView = 'list' | 'archived';

export type SidebarArchiveSection =
  | 'inbox'
  | 'threads'
  | 'issues'
  | 'feeds'
  | 'dashboards'
  | 'evals'
  | 'workflows'
  | 'automations'
  | 'terminal';

const SIDEBAR_ARCHIVE_SECTIONS: readonly SidebarArchiveSection[] = [
  'inbox',
  'threads',
  'issues',
  'feeds',
  'dashboards',
  'evals',
  'workflows',
  'automations',
  'terminal',
];

export const SIDEBAR_ARCHIVE_VIEW_DEFAULT: SidebarArchiveView = 'list';

export type SidebarArchiveViews = Partial<Record<SidebarArchiveSection, SidebarArchiveView>>;

export function isSidebarArchiveSection(id: string): id is SidebarArchiveSection {
  return (SIDEBAR_ARCHIVE_SECTIONS as readonly string[]).includes(id);
}

interface SidebarArchiveViewState {
  views: SidebarArchiveViews;
  setView: (section: SidebarArchiveSection, view: SidebarArchiveView) => void;
  toggle: (section: SidebarArchiveSection) => void;
}

export function normalizeArchiveView(value: unknown): SidebarArchiveView {
  return value === 'archived' ? 'archived' : 'list';
}

export function archiveViewLabel(view: SidebarArchiveView): 'List' | 'Archived' {
  return view === 'archived' ? 'Archived' : 'List';
}

export function archiveViewFor(
  views: SidebarArchiveViews,
  section: SidebarArchiveSection,
): SidebarArchiveView {
  return normalizeArchiveView(views[section]);
}

export function matchesArchiveView(view: SidebarArchiveView, archived: boolean): boolean {
  return view === 'archived' ? archived : !archived;
}

export function filterByArchiveView<T>(
  items: readonly T[],
  view: SidebarArchiveView,
  isArchived: (item: T) => boolean,
): T[] {
  return items.filter((item) => matchesArchiveView(view, isArchived(item)));
}

export const useArchiveViewStore = create<SidebarArchiveViewState>()(
  persist(
    (set) => ({
      views: {},
      setView: (section, view) =>
        set((state) => ({
          views: { ...state.views, [section]: normalizeArchiveView(view) },
        })),
      toggle: (section) =>
        set((state) => ({
          views: {
            ...state.views,
            [section]: archiveViewFor(state.views, section) === 'archived' ? 'list' : 'archived',
          },
        })),
    }),
    {
      name: SIDEBAR_ARCHIVE_VIEW_STORAGE_KEY,
      version: 2,
      migrate: () => ({ views: {} }) as SidebarArchiveViewState,
      partialize: (state) => ({ views: state.views }),
    },
  ),
);

export function useArchiveView(section: SidebarArchiveSection): SidebarArchiveView {
  return useArchiveViewStore((state) => archiveViewFor(state.views, section));
}

export function getArchiveView(section: SidebarArchiveSection): SidebarArchiveView {
  return archiveViewFor(useArchiveViewStore.getState().views, section);
}
