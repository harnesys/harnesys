import type * as monacoNs from 'monaco-editor';

export interface QueryCancellation {
  token: monacoNs.CancellationToken;
  cancel: () => void;
}

export function createQueryCancellation(): QueryCancellation {
  let cancelled = false;
  const listeners = new Set<() => unknown>();
  const token: monacoNs.CancellationToken = {
    get isCancellationRequested() {
      return cancelled;
    },
    onCancellationRequested(listener) {
      if (cancelled) {
        listener(undefined);
        return { dispose() {} };
      }
      const wrapped = () => listener(undefined);
      listeners.add(wrapped);
      return {
        dispose: () => {
          listeners.delete(wrapped);
        },
      };
    },
  };
  return {
    token,
    cancel: () => {
      if (cancelled) {
        return;
      }
      cancelled = true;
      for (const listener of listeners) {
        listener();
      }
      listeners.clear();
    },
  };
}
