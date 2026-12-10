import { useIssueBoardStore, useIssueStore } from '@/entities/issue';
import { type BoardGraph, buildBoardGraph } from './board-graph';

export function useBoardGraph(boardId: string): BoardGraph | null {
  const board = useIssueBoardStore((state) => state.boardById(boardId));
  const issues = useIssueStore((state) => state.items);
  if (!board) {
    return null;
  }
  return buildBoardGraph(board, issues);
}
