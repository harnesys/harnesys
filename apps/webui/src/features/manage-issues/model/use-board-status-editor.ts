import type { BoardStatus, BoardStatusInput } from '@harnesys/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useIssueBoardStore, useIssueStore } from '@/entities/issue';
import {
  ApiError,
  addBoardStatus,
  type IssueBoardRecord,
  listIssues,
  removeBoardStatus,
  reorderBoardStatuses,
  updateBoardStatus,
} from '@/shared/api';
import { toast } from '@/shared/ui/toast';
import { errorMessage } from './issue-errors';
import { moveIssueStatus } from './issues';

export interface StatusDeleteConflict {
  statusKey: string;
  count: number | null;
}

export type RemoveStatusResult =
  | { kind: 'removed' }
  | { kind: 'conflict'; conflict: StatusDeleteConflict }
  | { kind: 'failed' };

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function readConflict(error: unknown): StatusDeleteConflict | null {
  if (!(error instanceof ApiError) || error.status !== 409) {
    return null;
  }
  const details = asRecord(asRecord(error.body)?.details);
  return {
    statusKey: typeof details?.statusKey === 'string' ? details.statusKey : '',
    count: typeof details?.count === 'number' ? details.count : null,
  };
}

export function useBoardStatusEditor(input: { orgId: string; boardId: string }) {
  const upsertBoard = useIssueBoardStore((state) => state.upsert);
  const queryClient = useQueryClient();
  const refreshFlow = async (): Promise<void> => {
    await queryClient.invalidateQueries({
      queryKey: ['orgs', input.orgId, 'boards', input.boardId, 'flow'],
    });
  };
  const applyBoard = async (
    promise: Promise<IssueBoardRecord>,
    title: string,
  ): Promise<IssueBoardRecord | null> => {
    try {
      const board = await promise;
      upsertBoard(board);
      await refreshFlow();
      return board;
    } catch (error) {
      toast.add({ title, description: errorMessage(error), type: 'error' });
      return null;
    }
  };
  const addStatus = async (
    body: BoardStatusInput & { key: string },
  ): Promise<BoardStatus | null> => {
    const board = await applyBoard(
      addBoardStatus(input.orgId, input.boardId, body),
      'Could not add column',
    );
    if (board === null) {
      return null;
    }
    return board.statuses.find((status) => status.key === body.key) ?? null;
  };
  const patchStatus = async (
    status: BoardStatus,
    patch: Partial<BoardStatusInput>,
  ): Promise<boolean> => {
    const board = await applyBoard(
      updateBoardStatus(input.orgId, input.boardId, status.key, patch),
      'Column update failed',
    );
    return board !== null;
  };
  const moveStatus = (ordered: BoardStatus[], status: BoardStatus, delta: number): void => {
    const index = ordered.indexOf(status);
    const target = index + delta;
    if (index === -1 || target < 0 || target >= ordered.length) {
      return;
    }
    const keys = ordered.map((item) => item.key);
    const [movedKey] = keys.splice(index, 1);
    if (movedKey === undefined) {
      return;
    }
    keys.splice(target, 0, movedKey);
    void applyBoard(
      reorderBoardStatuses(input.orgId, input.boardId, keys),
      'Column reorder failed',
    );
  };
  const removeStatus = async (status: BoardStatus): Promise<RemoveStatusResult> => {
    try {
      const board = await removeBoardStatus(input.orgId, input.boardId, status.key);
      upsertBoard(board);
      await refreshFlow();
      return { kind: 'removed' };
    } catch (error) {
      const conflict = readConflict(error);
      if (conflict !== null) {
        return { kind: 'conflict', conflict };
      }
      toast.add({ title: 'Delete failed', description: errorMessage(error), type: 'error' });
      return { kind: 'failed' };
    }
  };
  const moveIssuesAndRemove = async (statusKey: string, targetKey: string): Promise<boolean> => {
    try {
      const boardIssues = await listIssues(input.orgId, {
        boardId: input.boardId,
        includeArchived: true,
      });
      const moving = boardIssues.filter((issue) => issue.statusKey === statusKey);
      const issueStore = useIssueStore.getState();
      for (const issue of moving) {
        issueStore.upsert(issue);
      }
      const moved = await Promise.all(
        moving.map((issue) => moveIssueStatus(input.orgId, issue.id, targetKey)),
      );
      if (moved.some((ok) => !ok)) {
        return false;
      }
      const board = await removeBoardStatus(input.orgId, input.boardId, statusKey);
      upsertBoard(board);
      await refreshFlow();
      return true;
    } catch (error) {
      toast.add({ title: 'Delete failed', description: errorMessage(error), type: 'error' });
      return false;
    }
  };
  return { addStatus, patchStatus, moveStatus, removeStatus, moveIssuesAndRemove };
}
