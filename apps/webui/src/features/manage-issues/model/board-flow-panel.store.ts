import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export const FLOW_PANEL_MIN_WIDTH = 300;
export const FLOW_PANEL_DEFAULT_WIDTH = 384;
export const FLOW_PANEL_MAX_WIDTH = 720;

interface BoardFlowPanelState {
  width: number;
  setWidth: (width: number) => void;
}

export const useBoardFlowPanelStore = create<BoardFlowPanelState>()(
  persist(
    (set) => ({
      width: FLOW_PANEL_DEFAULT_WIDTH,
      setWidth: (width) => set({ width }),
    }),
    { name: 'harnesys.board-flow-panel' },
  ),
);
