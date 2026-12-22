import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { SIDEBAR_ARCHIVE_VIEW_STORAGE_KEY } from '@/shared/config/constants';

export type SidebarArchiveView = 'list' | 'archived';

export const SIDEBAR_ARCHIVE_VIEW_DEFAULT: SidebarArchiveView = 'list';

interface SidebarArchiveViewState {
  view: SidebarArchiveView;
  setView: (view: SidebarArchiveView) => void;
  toggle: () => void;
}

export function normalizeArchiveView(value: unknown): SidebarArchiveView {
  return value === 'archived' ? 'archived' : 'list';
}

export function archiveViewLabel(view: SidebarArchiveView): 'List' | 'Archived' {
  return view === 'archived' ? 'Archived' : 'List';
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

export const useArchiveView = create<SidebarArchiveViewState>()(
  persist(
    (set) => ({
      view: SIDEBAR_ARCHIVE_VIEW_DEFAULT,
      setView: (view) => set({ view: normalizeArchiveView(view) }),
      toggle: () => set((state) => ({ view: state.view === 'archived' ? 'list' : 'archived' })),
    }),
    {
      name: SIDEBAR_ARCHIVE_VIEW_STORAGE_KEY,
      version: 1,
      migrate: (persisted) => {
        const state = (persisted ?? {}) as { view?: unknown };
        return { view: normalizeArchiveView(state.view) } as SidebarArchiveViewState;
      },
      partialize: (state) => ({ view: state.view }),
    },
  ),
);
