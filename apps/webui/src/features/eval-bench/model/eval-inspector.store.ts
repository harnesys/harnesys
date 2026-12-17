import { create } from 'zustand';

export type EvalInspectorMode = 'settings' | 'verdict';

interface EvalInspectorState {
  benchId: string | null;
  mode: EvalInspectorMode | null;
  participantId: string | null;
  openSettings: (benchId: string, participantId: string) => void;
  openVerdict: (benchId: string) => void;
  showOverview: (benchId: string) => void;
  close: () => void;
}

export const useEvalInspectorStore = create<EvalInspectorState>((set) => ({
  benchId: null,
  mode: null,
  participantId: null,
  openSettings: (benchId, participantId) => set({ benchId, mode: 'settings', participantId }),
  openVerdict: (benchId) => set({ benchId, mode: 'verdict', participantId: null }),
  showOverview: (benchId) => set({ benchId, mode: null, participantId: null }),
  close: () => set({ benchId: null, mode: null, participantId: null }),
}));
