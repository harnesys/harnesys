import type { AssigneeKind, IssueType } from '@harnesys/studio-shared';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  DEFAULT_ROADMAP_SETTINGS,
  type RoadmapGroupBy,
  type RoadmapSettings,
  type RoadmapZoom,
} from './roadmap-time';

export type IssueViewMode = 'kanban' | 'list' | 'diagram' | 'roadmap';

export interface IssueFilters {
  statuses: string[];
  priorities: number[];
  types: IssueType[];
  labels: string[];
  assigneeActorIds: string[];
  assigneeKinds: AssigneeKind[];
  archived: boolean;
}

export type IssueSortField =
  | 'priority'
  | 'createdAt'
  | 'updatedAt'
  | 'dueDate'
  | 'title'
  | 'type'
  | 'status';

export type IssueSortOrder = 'asc' | 'desc';

export interface IssueSort {
  field: IssueSortField;
  order: IssueSortOrder;
}

export interface BoardViewSettings {
  mode: IssueViewMode;
  hiddenStatuses: string[];
  filters: IssueFilters;
  sort: IssueSort;
  roadmap: RoadmapSettings;
}

export const EMPTY_ISSUE_FILTERS: IssueFilters = {
  statuses: [],
  priorities: [],
  types: [],
  labels: [],
  assigneeActorIds: [],
  assigneeKinds: [],
  archived: false,
};

function defaultSettings(): BoardViewSettings {
  return {
    mode: 'kanban',
    hiddenStatuses: [],
    filters: { ...EMPTY_ISSUE_FILTERS },
    sort: { field: 'priority', order: 'asc' },
    roadmap: { ...DEFAULT_ROADMAP_SETTINGS },
  };
}

interface IssueViewState {
  byBoard: Record<string, BoardViewSettings>;
  patch: (boardId: string, patch: Partial<BoardViewSettings>) => void;
  setFilters: (boardId: string, patch: Partial<IssueFilters>) => void;
  setSort: (boardId: string, field: IssueSortField) => void;
  setRoadmap: (boardId: string, patch: Partial<RoadmapSettings>) => void;
}

const DEFAULT_SETTINGS: BoardViewSettings = defaultSettings();

interface PersistedBoardSettings {
  mode?: IssueViewMode;
  roadmap?: Partial<RoadmapSettings>;
}

interface PersistedIssueViewState {
  byBoard?: Record<string, PersistedBoardSettings | undefined>;
}

function readSettings(state: IssueViewState, boardId: string): BoardViewSettings {
  return state.byBoard[boardId] ?? DEFAULT_SETTINGS;
}

function readZoom(value: RoadmapZoom | undefined): RoadmapZoom {
  return value === 'day' || value === 'month' || value === 'quarter' ? value : 'week';
}

function readGroupBy(value: RoadmapGroupBy | undefined): RoadmapGroupBy {
  return value === 'status' || value === 'assignee' || value === 'tree' ? value : 'none';
}

function readMode(value: IssueViewMode | undefined): IssueViewMode {
  return value === 'list' || value === 'diagram' || value === 'roadmap' ? value : 'kanban';
}

function readRoadmap(entry: Partial<RoadmapSettings> | undefined): RoadmapSettings {
  return {
    zoom: readZoom(entry?.zoom),
    groupBy: readGroupBy(entry?.groupBy),
    showFinished: entry?.showFinished === true,
    showLinks: entry?.showLinks !== false,
  };
}

function mergePersisted(persisted: unknown, current: IssueViewState): IssueViewState {
  const saved = (persisted ?? {}) as PersistedIssueViewState;
  const byBoard: Record<string, BoardViewSettings> = {};
  for (const [boardId, entry] of Object.entries(saved.byBoard ?? {})) {
    byBoard[boardId] = {
      ...defaultSettings(),
      mode: readMode(entry?.mode),
      roadmap: readRoadmap(entry?.roadmap),
    };
  }
  return { ...current, byBoard };
}

export const useIssueViewStore = create<IssueViewState>()(
  persist(
    (set) => ({
      byBoard: {},
      patch: (boardId, patch) => {
        set((state) => ({
          byBoard: { ...state.byBoard, [boardId]: { ...readSettings(state, boardId), ...patch } },
        }));
      },
      setFilters: (boardId, patch) => {
        set((state) => {
          const current = readSettings(state, boardId);
          return {
            byBoard: {
              ...state.byBoard,
              [boardId]: { ...current, filters: { ...current.filters, ...patch } },
            },
          };
        });
      },
      setSort: (boardId, field) => {
        set((state) => {
          const current = readSettings(state, boardId);
          const order =
            current.sort.field === field && current.sort.order === 'asc' ? 'desc' : 'asc';
          return {
            byBoard: { ...state.byBoard, [boardId]: { ...current, sort: { field, order } } },
          };
        });
      },
      setRoadmap: (boardId, patch) => {
        set((state) => {
          const current = readSettings(state, boardId);
          return {
            byBoard: {
              ...state.byBoard,
              [boardId]: { ...current, roadmap: { ...current.roadmap, ...patch } },
            },
          };
        });
      },
    }),
    {
      name: 'harnesys.issue-view',
      partialize: (state) => ({
        byBoard: Object.fromEntries(
          Object.entries(state.byBoard).map(([boardId, settings]) => [
            boardId,
            { mode: settings.mode, roadmap: settings.roadmap },
          ]),
        ),
      }),
      merge: mergePersisted,
    },
  ),
);

export function useBoardViewSettings(boardId: string): BoardViewSettings {
  return useIssueViewStore((state) => readSettings(state, boardId));
}
