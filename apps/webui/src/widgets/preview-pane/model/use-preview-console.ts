import { EMPTY_PREVIEW_LOGS, usePreviewConsoleStore } from './preview-console.store';

export function usePreviewConsole(tabId: string) {
  const logs = usePreviewConsoleStore((state) => state.logsByTab[tabId] ?? EMPTY_PREVIEW_LOGS);
  const clearLogs = usePreviewConsoleStore((state) => state.clearLogs);
  const evaluate = usePreviewConsoleStore((state) => state.evaluate);
  return {
    logs,
    clear: () => clearLogs(tabId),
    evaluate: (code: string) => evaluate(tabId, code),
  };
}
