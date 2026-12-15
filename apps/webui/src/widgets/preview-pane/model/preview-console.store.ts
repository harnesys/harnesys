import { create } from 'zustand';
import {
  appendPreviewLog,
  type PreviewConsoleEntry,
  type PreviewConsoleLevel,
} from './preview-bridge';

type PreviewEvaluator = (code: string) => void;

export const EMPTY_PREVIEW_LOGS: PreviewConsoleEntry[] = [];

interface PreviewConsoleState {
  logsByTab: Record<string, PreviewConsoleEntry[]>;
  evaluators: Record<string, PreviewEvaluator>;
  nextLogSeq: number;
  nextEvalSeq: number;
}

interface PreviewConsoleActions {
  appendLog: (
    tabId: string,
    level: PreviewConsoleLevel,
    text: string,
    timestamp: number | null,
  ) => void;
  clearLogs: (tabId: string) => void;
  nextEvalId: () => string;
  registerEvaluator: (tabId: string, evaluator: PreviewEvaluator) => void;
  unregisterEvaluator: (tabId: string, evaluator: PreviewEvaluator) => void;
  evaluate: (tabId: string, code: string) => void;
}

export const usePreviewConsoleStore = create<PreviewConsoleState & PreviewConsoleActions>(
  (set, get) => ({
    logsByTab: {},
    evaluators: {},
    nextLogSeq: 0,
    nextEvalSeq: 0,
    appendLog: (tabId, level, text, timestamp) => {
      set((state) => {
        const seq = state.nextLogSeq + 1;
        const entry: PreviewConsoleEntry = { id: `log-${seq}`, level, text, timestamp };
        const logs = state.logsByTab[tabId] ?? [];
        return {
          nextLogSeq: seq,
          logsByTab: { ...state.logsByTab, [tabId]: appendPreviewLog(logs, entry) },
        };
      });
    },
    clearLogs: (tabId) => {
      set((state) => {
        if (!(tabId in state.logsByTab)) {
          return state;
        }
        const logsByTab = { ...state.logsByTab };
        delete logsByTab[tabId];
        return { logsByTab };
      });
    },
    nextEvalId: () => {
      const seq = get().nextEvalSeq + 1;
      set({ nextEvalSeq: seq });
      return `eval-${seq}`;
    },
    registerEvaluator: (tabId, evaluator) => {
      set((state) => ({ evaluators: { ...state.evaluators, [tabId]: evaluator } }));
    },
    unregisterEvaluator: (tabId, evaluator) => {
      set((state) => {
        if (state.evaluators[tabId] !== evaluator) {
          return state;
        }
        const evaluators = { ...state.evaluators };
        delete evaluators[tabId];
        return { evaluators };
      });
    },
    evaluate: (tabId, code) => {
      get().evaluators[tabId]?.(code);
    },
  }),
);
