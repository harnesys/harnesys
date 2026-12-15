import type { InboxStatus } from '@harnesys/contracts';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { INBOX_FILTER_STORAGE_KEY } from '@/shared/config/constants';
import type { InboxEventSectionKey, InboxSort } from './inbox-events';

interface InboxFilterState {
  status: InboxStatus;
  hiddenKinds: InboxEventSectionKey[];
  collapsedKinds: InboxEventSectionKey[];
  sort: InboxSort;
  setStatus: (status: InboxStatus) => void;
  toggleKind: (kind: InboxEventSectionKey) => void;
  toggleCollapsedKind: (kind: InboxEventSectionKey) => void;
  setSort: (sort: InboxSort) => void;
  reset: () => void;
}

const FILTER_DEFAULTS = {
  status: 'unread' as InboxStatus,
  hiddenKinds: [] as InboxEventSectionKey[],
  sort: 'newest' as InboxSort,
};

const DEFAULTS = {
  ...FILTER_DEFAULTS,
  collapsedKinds: [] as InboxEventSectionKey[],
};

export const useInboxFilter = create<InboxFilterState>()(
  persist(
    (set) => ({
      ...DEFAULTS,
      setStatus: (status) => set({ status }),
      toggleKind: (kind) =>
        set((state) => ({
          hiddenKinds: state.hiddenKinds.includes(kind)
            ? state.hiddenKinds.filter((item) => item !== kind)
            : [...state.hiddenKinds, kind],
        })),
      toggleCollapsedKind: (kind) =>
        set((state) => ({
          collapsedKinds: state.collapsedKinds.includes(kind)
            ? state.collapsedKinds.filter((item) => item !== kind)
            : [...state.collapsedKinds, kind],
        })),
      setSort: (sort) => set({ sort }),
      reset: () => set({ ...FILTER_DEFAULTS }),
    }),
    {
      name: INBOX_FILTER_STORAGE_KEY,
      partialize: (state) => ({
        status: state.status,
        hiddenKinds: state.hiddenKinds,
        collapsedKinds: state.collapsedKinds,
        sort: state.sort,
      }),
    },
  ),
);

export function hasActiveInboxFilters(state: {
  status: InboxStatus;
  hiddenKinds: readonly InboxEventSectionKey[];
  sort: InboxSort;
}): boolean {
  return (
    state.status !== FILTER_DEFAULTS.status ||
    state.hiddenKinds.length > 0 ||
    state.sort !== FILTER_DEFAULTS.sort
  );
}
