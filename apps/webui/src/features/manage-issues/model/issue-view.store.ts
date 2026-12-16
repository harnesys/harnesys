import type { AssigneeKind, IssueType } from '@harnesys/studio-shared';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { MOBILE_BREAKPOINT } from '@/shared/config/constants';
import {
  clampPxPerDay,
  clampRoadmapListWidth,
  DEFAULT_ROADMAP_PX_PER_DAY,
  DEFAULT_ROADMAP_SETTINGS,
  ROADMAP_LIST_DEFAULT_WIDTH,
  ROADMAP_ZOOM_PRESETS,
  type RoadmapGroupBy,
  type RoadmapSettings,
} from './roadmap-time';

export type IssueViewMode = 'kanban' | 'list' | 'diagram' | 'flow' | 'roadmap';

export const EPIC_RAIL_DEFAULT_WIDTH = 224;
export const EPIC_RAIL_MIN_WIDTH = 160;
export const EPIC_RAIL_MAX_WIDTH = 360;

export interface EpicRailSettings {
  width: number;
  open: boolean;
}

export function clampEpicRailWidth(width: number): number {
  return Math.min(EPIC_RAIL_MAX_WIDTH, Math.max(EPIC_RAIL_MIN_WIDTH, width));
}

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
  epicRail: EpicRailSettings;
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

function epicRailDefaultOpen(): boolean {
  return typeof window === 'undefined' || window.innerWidth >= MOBILE_BREAKPOINT;
}

function defaultSettings(): BoardViewSettings {
  return {
    mode: 'kanban',
    hiddenStatuses: [],
    filters: { ...EMPTY_ISSUE_FILTERS },
    sort: { field: 'priority', order: 'asc' },
    roadmap: { ...DEFAULT_ROADMAP_SETTINGS },
    epicRail: { width: EPIC_RAIL_DEFAULT_WIDTH, open: epicRailDefaultOpen() },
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
  roadmap?: PersistedRoadmapSettings;
  epicRail?: PersistedEpicRailSettings;
}

type LegacyRoadmapZoom = 'day' | 'week' | 'month' | 'quarter';

interface PersistedRoadmapSettings {
  pxPerDay?: unknown;
  zoom?: unknown;
  groupBy?: RoadmapGroupBy;
  showFinished?: boolean;
  showLinks?: boolean;
  listWidth?: unknown;
  listOpen?: unknown;
}

interface PersistedEpicRailSettings {
  width?: unknown;
  open?: unknown;
}

interface PersistedIssueViewState {
  byBoard?: Record<string, PersistedBoardSettings | undefined>;
}

function readSettings(state: IssueViewState, boardId: string): BoardViewSettings {
  return state.byBoard[boardId] ?? DEFAULT_SETTINGS;
}

function readLegacyZoom(value: unknown): LegacyRoadmapZoom | null {
  return value === 'day' || value === 'week' || value === 'month' || value === 'quarter'
    ? value
    : null;
}

function readPxPerDay(entry: PersistedRoadmapSettings | undefined): number {
  const px = entry?.pxPerDay;
  if (typeof px === 'number' && Number.isFinite(px)) {
    return clampPxPerDay(px);
  }
  const legacy = readLegacyZoom(entry?.zoom);
  const preset = ROADMAP_ZOOM_PRESETS.find((option) => option.id === legacy);
  return preset?.pxPerDay ?? DEFAULT_ROADMAP_PX_PER_DAY;
}

function readGroupBy(value: RoadmapGroupBy | undefined): RoadmapGroupBy {
  return value === 'status' || value === 'assignee' || value === 'tree' ? value : 'none';
}

function readRoadmapListWidth(entry: PersistedRoadmapSettings | undefined): number {
  const width = entry?.listWidth;
  return typeof width === 'number' && Number.isFinite(width)
    ? clampRoadmapListWidth(width)
    : ROADMAP_LIST_DEFAULT_WIDTH;
}

function readEpicRailWidth(entry: PersistedEpicRailSettings | undefined): number {
  const width = entry?.width;
  return typeof width === 'number' && Number.isFinite(width)
    ? clampEpicRailWidth(width)
    : EPIC_RAIL_DEFAULT_WIDTH;
}

function readEpicRail(entry: PersistedEpicRailSettings | undefined): EpicRailSettings {
  return {
    width: readEpicRailWidth(entry),
    open: epicRailDefaultOpen() && entry?.open !== false,
  };
}

function readMode(value: IssueViewMode | undefined): IssueViewMode {
  return value === 'list' || value === 'diagram' || value === 'flow' || value === 'roadmap'
    ? value
    : 'kanban';
}

function readRoadmap(entry: PersistedRoadmapSettings | undefined): RoadmapSettings {
  return {
    pxPerDay: readPxPerDay(entry),
    groupBy: readGroupBy(entry?.groupBy),
    showFinished: entry?.showFinished === true,
    showLinks: entry?.showLinks !== false,
    listWidth: readRoadmapListWidth(entry),
    listOpen: entry?.listOpen !== false,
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
      epicRail: readEpicRail(entry?.epicRail),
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
            { mode: settings.mode, roadmap: settings.roadmap, epicRail: settings.epicRail },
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
