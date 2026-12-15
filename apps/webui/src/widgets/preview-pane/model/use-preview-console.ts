import { useRef, useState } from 'react';
import {
  appendPreviewLog,
  type PreviewConsoleEntry,
  type PreviewConsoleLevel,
} from './preview-bridge';

export function usePreviewConsole() {
  const [open, setOpen] = useState(false);
  const [logs, setLogs] = useState<PreviewConsoleEntry[]>([]);
  const logSeqRef = useRef(0);
  const evalSeqRef = useRef(0);
  const appendLog = (level: PreviewConsoleLevel, text: string, timestamp: number | null) => {
    logSeqRef.current += 1;
    const entry: PreviewConsoleEntry = {
      id: `log-${logSeqRef.current}`,
      level,
      text,
      timestamp,
    };
    setLogs((previous) => appendPreviewLog(previous, entry));
  };
  return {
    open,
    logs,
    appendLog,
    clear: () => setLogs([]),
    toggleOpen: () => setOpen((value) => !value),
    close: () => setOpen(false),
    nextEvalId: () => {
      evalSeqRef.current += 1;
      return `eval-${evalSeqRef.current}`;
    },
  };
}
