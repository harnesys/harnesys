import type {
  IssueBoardRecord,
  IssueBoardRules,
  IssueLabelRecord,
  IssueRecord,
} from '@harnesys/studio-shared';
import { create } from 'zustand';

interface IssueStore {
  items: IssueRecord[];
  detailRevision: Record<string, number>;
  byId: (id: string) => IssueRecord | undefined;
  inBoard: (boardId: string) => IssueRecord[];
  upsert: (issue: IssueRecord) => void;
  remove: (issueId: string) => void;
  replaceAll: (issues: IssueRecord[]) => void;
  setAttachmentCount: (issueId: string, count: number) => void;
  bumpDetail: (issueId: string) => void;
}

export const useIssueStore = create<IssueStore>((set, get) => ({
  items: [],
  detailRevision: {},
  byId: (id) => get().items.find((item) => item.id === id),
  inBoard: (boardId) => get().items.filter((item) => item.boardId === boardId),
  upsert: (issue) => {
    set((state) => ({
      items: state.items.some((item) => item.id === issue.id)
        ? state.items.map((item) =>
            item.id === issue.id
              ? { ...item, ...issue, dispatch: issue.dispatch ?? item.dispatch }
              : item,
          )
        : [...state.items, issue],
    }));
  },
  remove: (issueId) => {
    set((state) => {
      const children = new Map<string, string[]>();
      for (const item of state.items) {
        if (item.parentIssueId === null) {
          continue;
        }
        children.set(item.parentIssueId, [...(children.get(item.parentIssueId) ?? []), item.id]);
      }
      const removed = new Set<string>();
      const pending = [issueId];
      for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
        if (removed.has(id)) {
          continue;
        }
        removed.add(id);
        pending.push(...(children.get(id) ?? []));
      }
      const detailRevision = Object.fromEntries(
        Object.entries(state.detailRevision).filter(([id]) => !removed.has(id)),
      );
      return {
        items: state.items.filter((item) => !removed.has(item.id)),
        detailRevision,
      };
    });
  },
  replaceAll: (issues) => {
    set({ items: issues });
  },
  setAttachmentCount: (issueId, count) => {
    set((state) => ({
      items: state.items.map((item) =>
        item.id === issueId ? { ...item, attachmentCount: count } : item,
      ),
    }));
  },
  bumpDetail: (issueId) => {
    set((state) => ({
      detailRevision: {
        ...state.detailRevision,
        [issueId]: (state.detailRevision[issueId] ?? 0) + 1,
      },
    }));
  },
}));

interface IssueBoardStore {
  boards: IssueBoardRecord[];
  boardById: (id: string) => IssueBoardRecord | undefined;
  rulesFor: (boardId: string) => IssueBoardRules;
  upsert: (board: IssueBoardRecord) => void;
  remove: (boardId: string) => void;
  replaceAll: (boards: IssueBoardRecord[]) => void;
}

export const useIssueBoardStore = create<IssueBoardStore>((set, get) => ({
  boards: [],
  boardById: (id) => get().boards.find((item) => item.id === id),
  rulesFor: (boardId) => get().boards.find((item) => item.id === boardId)?.rules ?? [],
  upsert: (board) => {
    set((state) => ({
      boards: state.boards.some((item) => item.id === board.id)
        ? state.boards.map((item) => (item.id === board.id ? board : item))
        : [...state.boards, board],
    }));
  },
  remove: (boardId) => {
    set((state) => ({
      boards: state.boards.filter((item) => item.id !== boardId),
    }));
  },
  replaceAll: (boards) => {
    set({ boards });
  },
}));

interface IssueLabelStore {
  items: IssueLabelRecord[];
  byId: (id: string) => IssueLabelRecord | undefined;
  upsert: (label: IssueLabelRecord) => void;
  remove: (labelId: string) => void;
  replaceAll: (labels: IssueLabelRecord[]) => void;
}

export const useIssueLabelStore = create<IssueLabelStore>((set, get) => ({
  items: [],
  byId: (id) => get().items.find((item) => item.id === id),
  upsert: (label) => {
    set((state) => ({
      items: state.items.some((item) => item.id === label.id)
        ? state.items.map((item) => (item.id === label.id ? label : item))
        : [...state.items, label],
    }));
  },
  remove: (labelId) => {
    set((state) => ({
      items: state.items.filter((item) => item.id !== labelId),
    }));
  },
  replaceAll: (labels) => {
    set({ items: labels });
  },
}));
