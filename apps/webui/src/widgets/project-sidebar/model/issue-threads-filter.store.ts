import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { ISSUE_THREADS_FILTER_STORAGE_KEY } from '@/shared/config/constants';

export const ISSUE_THREADS_SCOPE_CURRENT = 'current';
export const ISSUE_THREADS_SCOPE_ALL = 'all';
const BOARD_SCOPE_PREFIX = 'board:';

export function boardScopeOf(boardId: string): string {
  return `${BOARD_SCOPE_PREFIX}${boardId}`;
}

export function boardIdOfScope(scope: string): string | null {
  return scope.startsWith(BOARD_SCOPE_PREFIX) ? scope.slice(BOARD_SCOPE_PREFIX.length) : null;
}

interface IssueThreadsFilterState {
  boardScope: string;
  hiddenStatuses: string[];
  onlyActive: boolean;
  showFinished: boolean;
  showArchived: boolean;
  expanded: boolean;
  setBoardScope: (scope: string) => void;
  toggleStatus: (key: string) => void;
  toggleOnlyActive: () => void;
  toggleShowFinished: () => void;
  toggleShowArchived: () => void;
  toggleExpanded: () => void;
  reset: () => void;
}

const DEFAULTS = {
  boardScope: ISSUE_THREADS_SCOPE_CURRENT,
  hiddenStatuses: [] as string[],
  onlyActive: false,
  showFinished: false,
  showArchived: false,
  expanded: true,
} as const;

export const useIssueThreadsFilter = create<IssueThreadsFilterState>()(
  persist(
    (set) => ({
      ...DEFAULTS,
      setBoardScope: (boardScope) => set({ boardScope }),
      toggleStatus: (key) =>
        set((state) => ({
          hiddenStatuses: state.hiddenStatuses.includes(key)
            ? state.hiddenStatuses.filter((item) => item !== key)
            : [...state.hiddenStatuses, key],
        })),
      toggleOnlyActive: () => set((state) => ({ onlyActive: !state.onlyActive })),
      toggleShowFinished: () => set((state) => ({ showFinished: !state.showFinished })),
      toggleShowArchived: () => set((state) => ({ showArchived: !state.showArchived })),
      toggleExpanded: () => set((state) => ({ expanded: !state.expanded })),
      reset: () => set({ ...DEFAULTS }),
    }),
    {
      name: ISSUE_THREADS_FILTER_STORAGE_KEY,
      version: 2,
      migrate: (persisted) => {
        const state = (persisted ?? {}) as Partial<IssueThreadsFilterState>;
        return {
          ...state,
          hiddenStatuses: state.hiddenStatuses ?? [],
          showArchived: state.showArchived ?? false,
        } as IssueThreadsFilterState;
      },
      partialize: (state) => ({
        boardScope: state.boardScope,
        hiddenStatuses: state.hiddenStatuses,
        onlyActive: state.onlyActive,
        showFinished: state.showFinished,
        showArchived: state.showArchived,
        expanded: state.expanded,
      }),
    },
  ),
);
