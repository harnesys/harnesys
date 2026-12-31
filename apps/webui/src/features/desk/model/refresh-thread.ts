import { useSessionStore } from '@/entities/session';
import { toClientThread, useThreadStore } from '@/entities/thread';
import { syncRunStateFromThread } from '@/features/send-message/model/sync-run-state';
import { getThreadHistory, getThreadSummary, syncThreadEvents } from '@/shared/api';
import { THREAD_RENDER_RUNS } from '@/shared/config/constants';
import { trace } from '@/shared/lib/trace';

const inflight = new Map<string, Promise<boolean>>();

export interface RefreshThreadOptions {
  force?: boolean;
  tail?: boolean;
  aroundThreadSeq?: number;
  aroundRunId?: string;
}

export function refreshThread(threadId: string, options?: RefreshThreadOptions): Promise<boolean> {
  const session = useSessionStore.getState();
  if (!options?.force && session.history[threadId] !== undefined && session.activeRuns[threadId]) {
    return Promise.resolve(false);
  }
  const running = inflight.get(threadId);
  if (running) {
    return running;
  }
  const task = runRefresh(threadId, options).finally(() => {
    if (inflight.get(threadId) === task) {
      inflight.delete(threadId);
    }
  });
  inflight.set(threadId, task);
  return task;
}

async function loadHistoryPage(
  threadId: string,
  focus?: { aroundThreadSeq?: number; aroundRunId?: string },
): Promise<boolean> {
  const expectVersionBefore = useSessionStore.getState().history[threadId]?.windowVersion ?? null;
  const requestedAt = performance.now();
  const around = focus?.aroundThreadSeq !== undefined || focus?.aroundRunId !== undefined;
  const page = await getThreadHistory(
    threadId,
    around
      ? {
          ...(focus?.aroundThreadSeq === undefined
            ? {}
            : { aroundThreadSeq: focus.aroundThreadSeq }),
          ...(focus?.aroundRunId === undefined ? {} : { aroundRunId: focus.aroundRunId }),
        }
      : { limitRuns: THREAD_RENDER_RUNS },
  );
  const fetchedAt = performance.now();
  if (around) {
    useSessionStore.getState().dropThreadLog(threadId);
  }
  const expectVersion = around ? null : expectVersionBefore;
  syncRunStateFromThread(page.summary.id, page.summary.activeRun ?? null);
  const applied = useSessionStore.getState().applyHistoryPage(threadId, page, { expectVersion });
  trace('history', 'cold page', {
    threadId,
    kind: page.kind,
    aroundThreadSeq: focus?.aroundThreadSeq,
    aroundRunId: focus?.aroundRunId,
    events: page.events.length,
    fetchMs: Math.round(fetchedAt - requestedAt),
    applyMs: Math.round(performance.now() - fetchedAt),
    applied,
  });
  return applied;
}

async function runRefresh(threadId: string, options?: RefreshThreadOptions): Promise<boolean> {
  const session = useSessionStore.getState();
  const window = session.history[threadId];
  const thread = useThreadStore.getState().byId(threadId);
  if (
    options?.tail ||
    options?.aroundThreadSeq !== undefined ||
    options?.aroundRunId !== undefined ||
    window === undefined ||
    thread?.parentThreadId
  ) {
    await loadHistoryPage(
      threadId,
      options?.aroundThreadSeq === undefined && options?.aroundRunId === undefined
        ? undefined
        : {
            ...(options?.aroundThreadSeq === undefined
              ? {}
              : { aroundThreadSeq: options.aroundThreadSeq }),
            ...(options?.aroundRunId === undefined ? {} : { aroundRunId: options.aroundRunId }),
          },
    );
    return true;
  }
  const expectVersion = window.windowVersion;
  let cursor = window.maxThreadSeq;
  for (;;) {
    const requestedAt = performance.now();
    const requestedAfter = cursor;
    const response = await syncThreadEvents(threadId, requestedAfter);
    const fetchedAt = performance.now();
    syncRunStateFromThread(response.summary.id, response.summary.activeRun ?? null);
    const applied = useSessionStore
      .getState()
      .applyThreadSync(threadId, response, expectVersion, requestedAfter);
    trace('history', 'sync', {
      threadId,
      afterThreadSeq: cursor,
      events: response.events.length,
      hasMore: response.hasMore,
      applied,
      fetchMs: Math.round(fetchedAt - requestedAt),
      applyMs: Math.round(performance.now() - fetchedAt),
    });
    if (applied === 'stale') {
      return false;
    }
    if (applied === 'reload') {
      await loadHistoryPage(threadId);
      return true;
    }
    if (!response.hasMore || response.cursor <= cursor) {
      return true;
    }
    cursor = response.cursor;
  }
}

export async function ensureThreadCached(threadId: string): Promise<boolean> {
  if (useThreadStore.getState().byId(threadId)) {
    return true;
  }
  try {
    const summary = await getThreadSummary(threadId);
    useThreadStore.getState().upsert(toClientThread(summary));
    syncRunStateFromThread(summary.id, summary.activeRun ?? null);
    return true;
  } catch {
    return false;
  }
}
