import type * as monacoNs from 'monaco-editor';
import { type LspDocumentChange, lspSyncDocument } from '@/shared/api/org-lsp';

const SYNC_DEBOUNCE_MS = 250;
const MAX_RETRY_MS = 8000;

export interface LspDocumentSyncArgs {
  orgId: string;
  sourceId: string;
  worktreeId?: string;
  path: string;
  model: monacoNs.editor.ITextModel;
  onSynced?: () => void;
  onError?: (error: unknown) => void;
}

export interface LspDocumentSync {
  flush(): Promise<void>;
  resync(): void;
  dispose(): void;
}

type StepOutcome = 'continue' | 'stop' | 'retry';

export function attachLspDocumentSync(args: LspDocumentSyncArgs): LspDocumentSync {
  const { orgId, sourceId, worktreeId, path, model, onSynced, onError } = args;
  let disposed = false;
  let snapshotNeeded = true;
  let pendingChanges: LspDocumentChange[] = [];
  let ackVersion = -1;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let active: Promise<void> | null = null;
  let retryDelay = SYNC_DEBOUNCE_MS;
  let requestController: AbortController | null = null;

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const schedule = (delay = SYNC_DEBOUNCE_MS) => {
    if (disposed) {
      return;
    }
    if (timer !== null) {
      clearTimeout(timer);
    }
    timer = setTimeout(() => {
      timer = null;
      void drain();
    }, delay);
  };

  const request = (input: {
    version: number;
    baseVersion?: number;
    text?: string;
    changes?: LspDocumentChange[];
  }) => {
    requestController = new AbortController();
    const signal = requestController.signal;
    return lspSyncDocument(
      orgId,
      {
        sourceId,
        path,
        ...(worktreeId ? { worktreeId } : {}),
        version: input.version,
        ...(input.baseVersion !== undefined ? { baseVersion: input.baseVersion } : {}),
        ...(input.text !== undefined ? { text: input.text } : {}),
        ...(input.changes !== undefined ? { changes: input.changes } : {}),
      },
      signal,
    );
  };

  const retryLater = (error: unknown): StepOutcome => {
    if (disposed) {
      return 'stop';
    }
    snapshotNeeded = true;
    onError?.(error);
    schedule(retryDelay);
    retryDelay = Math.min(retryDelay * 2, MAX_RETRY_MS);
    return 'retry';
  };

  const runSnapshot = async (): Promise<StepOutcome> => {
    snapshotNeeded = false;
    pendingChanges = [];
    const version = model.getVersionId();
    const text = model.getValue();
    try {
      const result = await request({ version, text });
      if (disposed) {
        return 'stop';
      }
      if (result.needSnapshot) {
        snapshotNeeded = true;
        schedule(retryDelay);
        retryDelay = Math.min(retryDelay * 2, MAX_RETRY_MS);
        return 'retry';
      }
      ackVersion = version;
      retryDelay = SYNC_DEBOUNCE_MS;
      onSynced?.();
      return 'continue';
    } catch (error) {
      return retryLater(error);
    }
  };

  const runIncremental = async (): Promise<StepOutcome> => {
    const changes = pendingChanges;
    pendingChanges = [];
    const version = model.getVersionId();
    try {
      const result = await request({ version, baseVersion: ackVersion, changes });
      if (disposed) {
        return 'stop';
      }
      if (result.needSnapshot) {
        snapshotNeeded = true;
        pendingChanges = [];
        return 'continue';
      }
      ackVersion = version;
      retryDelay = SYNC_DEBOUNCE_MS;
      return 'continue';
    } catch (error) {
      pendingChanges = [];
      return retryLater(error);
    }
  };

  const drain = (): Promise<void> => {
    if (active !== null) {
      return active;
    }
    active = (async () => {
      while (!disposed) {
        if (snapshotNeeded) {
          if ((await runSnapshot()) !== 'continue') {
            return;
          }
          continue;
        }
        if (pendingChanges.length === 0) {
          return;
        }
        if (ackVersion < 0) {
          snapshotNeeded = true;
          continue;
        }
        if ((await runIncremental()) !== 'continue') {
          return;
        }
      }
    })().finally(() => {
      active = null;
      requestController = null;
      if (!disposed && timer === null && (snapshotNeeded || pendingChanges.length > 0)) {
        schedule(SYNC_DEBOUNCE_MS);
      }
    });
    return active;
  };

  const changeSubscription = model.onDidChangeContent((event) => {
    if (disposed) {
      return;
    }
    pendingChanges.push(...toLspChanges(event));
    if (active !== null) {
      return;
    }
    schedule(SYNC_DEBOUNCE_MS);
  });

  const flush = async (): Promise<void> => {
    if (disposed) {
      return;
    }
    clearTimer();
    while (!disposed && (snapshotNeeded || pendingChanges.length > 0 || active !== null)) {
      if (active !== null) {
        await active;
        continue;
      }
      await drain();
      if (timer !== null) {
        break;
      }
    }
  };

  const resync = () => {
    if (disposed) {
      return;
    }
    clearTimer();
    snapshotNeeded = true;
    pendingChanges = [];
    void drain();
  };

  resync();

  return {
    flush,
    resync,
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      clearTimer();
      changeSubscription.dispose();
      requestController?.abort();
    },
  };
}

function toLspChanges(event: monacoNs.editor.IModelContentChangedEvent): LspDocumentChange[] {
  return event.changes.map((change) => ({
    range: {
      start: {
        line: change.range.startLineNumber - 1,
        character: change.range.startColumn - 1,
      },
      end: {
        line: change.range.endLineNumber - 1,
        character: change.range.endColumn - 1,
      },
    },
    text: change.text,
  }));
}
