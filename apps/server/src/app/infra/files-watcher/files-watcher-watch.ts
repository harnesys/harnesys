import { watch } from 'node:fs';
import type { ProjectFileEvent } from '@harnesys/studio-shared';
import { FILES_WATCHER_COALESCE_MS, SAFETY_NAMES } from '../../../const.ts';
import { trace } from '../../libs/trace.ts';
import { type GitWatch, startGitWatcher } from './files-watcher-git.ts';
import { KnownPaths, scanKnownPaths } from './files-watcher-known.ts';
import { processBatch, type RawEventType, rescanTree } from './files-watcher-rescan.ts';

interface WatchState {
  sourceId: string;
  projectPath: string;
  known: KnownPaths;
  knownReady: boolean;
  ready: Promise<void>;
  touched: Set<string>;
  pending: Map<string, RawEventType>;
  timer: ReturnType<typeof setTimeout> | null;
  processing: boolean;
  watcher: ReturnType<typeof watch> | null;
  treeScanTimer: ReturnType<typeof setTimeout> | null;
  treeScanRunning: boolean;
  closed: boolean;
}

export interface ProjectFileWatch {
  close(): void;
}

export interface ProjectFileWatchInput {
  sourceId: string;
  projectPath: string;
  onEvent: (event: ProjectFileEvent) => void;
  onGitChange: () => void;
}

export function startProjectFileWatch(input: ProjectFileWatchInput): ProjectFileWatch {
  const state: WatchState = {
    sourceId: input.sourceId,
    projectPath: input.projectPath,
    known: new KnownPaths(),
    knownReady: false,
    ready: Promise.resolve(),
    touched: new Set(),
    pending: new Map(),
    timer: null,
    processing: false,
    watcher: null,
    treeScanTimer: null,
    treeScanRunning: false,
    closed: false,
  };
  const emit = (events: ProjectFileEvent[]) => {
    for (const event of events) {
      if (state.closed) {
        return;
      }
      try {
        input.onEvent(event);
      } catch (err) {
        trace('files-watcher', 'listener error', { error: String(err) });
      }
    }
  };
  const schedule = () => {
    if (state.closed || state.timer || state.processing) {
      return;
    }
    state.timer = setTimeout(() => {
      state.timer = null;
      void flush();
    }, FILES_WATCHER_COALESCE_MS);
  };
  const scheduleTreeScan = () => {
    if (state.closed || state.treeScanRunning || state.treeScanTimer) {
      return;
    }
    state.treeScanTimer = setTimeout(() => {
      state.treeScanTimer = null;
      if (state.closed) {
        return;
      }
      state.treeScanRunning = true;
      void rescanTree(state)
        .then((events) => emit(events))
        .catch((err) => {
          trace('files-watcher', 'tree scan failed', { error: String(err) });
        })
        .finally(() => {
          state.treeScanRunning = false;
        });
    }, FILES_WATCHER_COALESCE_MS);
  };
  const flush = async () => {
    if (!(await waitKnownReady(state))) {
      return;
    }
    state.processing = true;
    const batch = state.pending;
    state.pending = new Map();
    let events: ProjectFileEvent[] = [];
    let needsTreeScan = false;
    try {
      ({ events, needsTreeScan } = await processBatch(state, batch));
    } catch (err) {
      trace('files-watcher', 'flush error', { error: String(err) });
    } finally {
      state.processing = false;
      emit(events);
      if (needsTreeScan) {
        scheduleTreeScan();
      }
      if (state.pending.size > 0 && !state.closed) {
        schedule();
      }
    }
  };
  state.ready = scanKnownPaths(input.projectPath, SAFETY_NAMES)
    .then((known) => {
      if (state.closed) {
        return;
      }
      for (const path of state.touched) {
        known.deleteSubtree(path);
      }
      state.known = known;
    })
    .catch((err) => {
      trace('files-watcher', 'initial scan failed', {
        sourceId: input.sourceId,
        error: String(err),
      });
    })
    .finally(() => {
      state.knownReady = true;
      state.touched.clear();
      if (!state.closed && state.pending.size > 0) {
        schedule();
      }
    });
  try {
    const watcher = watch(input.projectPath, { recursive: true }, (eventType, filename) => {
      if (state.closed || !filename) {
        return;
      }
      const relPath = normalizeRelPath(String(filename));
      if (!relPath || relPath.split('/').some((part) => SAFETY_NAMES.has(part))) {
        return;
      }
      const rawType: RawEventType = eventType === 'change' ? 'change' : 'rename';
      const prev = state.pending.get(relPath);
      state.pending.set(relPath, prev === 'rename' ? 'rename' : rawType);
      if (!state.knownReady) {
        state.touched.add(relPath);
      }
      schedule();
    });
    watcher.on('error', (err) => {
      trace('files-watcher', 'fs.watch error', { sourceId: input.sourceId, error: String(err) });
    });
    state.watcher = watcher;
    trace('files-watcher', 'watch started (shared)', {
      sourceId: input.sourceId,
      projectPath: input.projectPath,
    });
  } catch (err) {
    trace('files-watcher', 'watch failed to start', {
      sourceId: input.sourceId,
      error: String(err),
    });
  }
  let gitWatch: GitWatch | null = null;
  void startGitWatcher({
    sourceId: input.sourceId,
    projectRoot: input.projectPath,
    onEvent: (event) => {
      if (!state.closed) {
        emit([event]);
      }
    },
    onChange: input.onGitChange,
  }).then((handle) => {
    if (state.closed) {
      handle.close();
    } else {
      gitWatch = handle;
    }
  });
  return {
    close() {
      if (state.closed) {
        return;
      }
      state.closed = true;
      if (state.timer) {
        clearTimeout(state.timer);
        state.timer = null;
      }
      if (state.treeScanTimer) {
        clearTimeout(state.treeScanTimer);
        state.treeScanTimer = null;
      }
      if (state.watcher) {
        try {
          state.watcher.close();
        } catch {}
      }
      gitWatch?.close();
      trace('files-watcher', 'watch closed', { sourceId: state.sourceId });
    },
  };
}

async function waitKnownReady(state: WatchState): Promise<boolean> {
  if (state.closed) {
    return false;
  }
  if (!state.knownReady) {
    await state.ready;
  }
  return !state.closed;
}

function normalizeRelPath(raw: string): string | null {
  const path = raw.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
  if (!path || path.startsWith('/') || path.includes('\0')) {
    return null;
  }
  return path;
}
