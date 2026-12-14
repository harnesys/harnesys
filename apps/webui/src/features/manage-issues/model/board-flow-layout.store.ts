import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface BoardFlowNodePosition {
  x: number;
  y: number;
}

interface BoardFlowLayoutState {
  byBoard: Record<string, Record<string, BoardFlowNodePosition>>;
  setPositions: (boardId: string, positions: Record<string, BoardFlowNodePosition>) => void;
  clear: (boardId: string) => void;
}

export const useBoardFlowLayoutStore = create<BoardFlowLayoutState>()(
  persist(
    (set) => ({
      byBoard: {},
      setPositions: (boardId, positions) => {
        set((state) => ({ byBoard: { ...state.byBoard, [boardId]: positions } }));
      },
      clear: (boardId) => {
        set((state) => {
          const next = { ...state.byBoard };
          delete next[boardId];
          return { byBoard: next };
        });
      },
    }),
    { name: 'harnesys.board-flow-layout' },
  ),
);

export function savedBoardFlowPositions(
  boardId: string,
): Record<string, BoardFlowNodePosition> | undefined {
  return useBoardFlowLayoutStore.getState().byBoard[boardId];
}
