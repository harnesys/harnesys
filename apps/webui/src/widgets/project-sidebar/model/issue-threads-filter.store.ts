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
  expanded: boolean;
  setBoardScope: (scope: string) => void;
  toggleStatus: (key: string) => void;
  toggleOnlyActive: () => void;
  toggleShowFinished: () => void;
  toggleExpanded: () => void;
  reset: () => void;
}

const DEFAULTS = {
  boardScope: ISSUE_THREADS_SCOPE_CURRENT,
  hiddenStatuses: [] as string[],
  onlyActive: false,
  showFinished: false,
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
      toggleExpanded: () => set((state) => ({ expanded: !state.expanded })),
      reset: () => set({ ...DEFAULTS }),
    }),
    {
      name: ISSUE_THREADS_FILTER_STORAGE_KEY,
      version: 3,
      migrate: (persisted) => {
        const state = (persisted ?? {}) as Partial<IssueThreadsFilterState> & {
          showArchived?: boolean;
        };
        return {
          boardScope: state.boardScope ?? DEFAULTS.boardScope,
          hiddenStatuses: state.hiddenStatuses ?? [],
          onlyActive: state.onlyActive ?? false,
          showFinished: state.showFinished ?? false,
          expanded: state.expanded ?? true,
        } as IssueThreadsFilterState;
      },
      partialize: (state) => ({
        boardScope: state.boardScope,
        hiddenStatuses: state.hiddenStatuses,
        onlyActive: state.onlyActive,
        showFinished: state.showFinished,
        expanded: state.expanded,
      }),
    },
  ),
);
