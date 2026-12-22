import { create } from 'zustand';

export type EvalInspectorMode = 'settings' | 'trial';

interface EvalInspectorState {
  benchId: string | null;
  mode: EvalInspectorMode | null;
  participantId: string | null;
  trialId: string | null;
  openSettings: (benchId: string, participantId: string) => void;
  openTrial: (benchId: string, trialId: string) => void;
  showOverview: (benchId: string) => void;
  close: () => void;
}

export const useEvalInspectorStore = create<EvalInspectorState>((set) => ({
  benchId: null,
  mode: null,
  participantId: null,
  trialId: null,
  openSettings: (benchId, participantId) =>
    set({ benchId, mode: 'settings', participantId, trialId: null }),
  openTrial: (benchId, trialId) => set({ benchId, mode: 'trial', participantId: null, trialId }),
  showOverview: (benchId) => set({ benchId, mode: null, participantId: null, trialId: null }),
  close: () => set({ benchId: null, mode: null, participantId: null, trialId: null }),
}));
