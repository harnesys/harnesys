import type { RunEngine, RunLifecycleStore, SessionEvent } from 'harnesys';
import type { TerminalSessionsPort } from '../../domain/terminal/terminal-session.port.ts';
import { listQueuedThreadMessages } from '../org-sqlite/thread-message-queue.store.ts';
import type { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { PendingThreadReports } from './pending-thread-reports.ts';
import type { TargetCache } from './prepare-org-target.ts';
import type { ThreadSessionRef } from './wait-ticker.ts';

const TERMINAL_EVENT_TYPES = new Set(['run.completed', 'run.failed', 'run.cancelled']);

export interface ThreadCacheMaps {
  threadSessions: Map<string, ThreadSessionRef>;
  targetCache: TargetCache;
  sessionRequested: Map<string, string[]>;
  sessionRequestedModes: Map<string, string | undefined>;
}

export interface ThreadCacheEvictionDeps extends ThreadCacheMaps {
  orgId?: string;
  lifecycle: Pick<RunLifecycleStore, 'activeByThread'>;
  engine: Pick<RunEngine, 'backgroundListByThread'>;
  pendingReports: Pick<PendingThreadReports, 'count'>;
  terminalSessions?: Pick<TerminalSessionsPort, 'jobRegistry'> | undefined;
  persistence?: PersistenceProvider | undefined;
  queuedCount?: ((threadId: string) => Promise<number>) | undefined;
  isBusy?: ((threadId: string) => boolean) | undefined;
}

export interface ThreadCacheEvictor {
  schedule: (threadId: string) => void;
  sweep: () => void;
}

export function isRunTerminalEvent(event: SessionEvent): boolean {
  return TERMINAL_EVENT_TYPES.has(event.type);
}

export function evictThreadCaches(maps: ThreadCacheMaps, threadId: string): void {
  const prefix = `${threadId}:`;
  for (const key of [...maps.threadSessions.keys()]) {
    if (key.startsWith(prefix)) {
      maps.threadSessions.delete(key);
    }
  }
  for (const key of [...maps.targetCache.keys()]) {
    if (key.startsWith(prefix)) {
      maps.targetCache.delete(key);
    }
  }
  maps.sessionRequested.delete(threadId);
  maps.sessionRequestedModes.delete(threadId);
}

export async function evictThreadCachesIfIdle(
  deps: ThreadCacheEvictionDeps,
  threadId: string,
): Promise<boolean> {
  if (deps.isBusy?.(threadId) === true) {
    return false;
  }
  if (hasBackgroundWork(deps, threadId)) {
    return false;
  }
  if ((await queuedCountOf(deps, threadId)) > 0) {
    return false;
  }
  const active = await deps.lifecycle.activeByThread(threadId);
  if (active !== null) {
    return false;
  }
  if (deps.isBusy?.(threadId) === true || hasBackgroundWork(deps, threadId)) {
    return false;
  }
  if ((await queuedCountOf(deps, threadId)) > 0) {
    return false;
  }
  evictThreadCaches(deps, threadId);
  return true;
}

function hasBackgroundWork(deps: ThreadCacheEvictionDeps, threadId: string): boolean {
  const backgroundRunning = deps.engine
    .backgroundListByThread(threadId)
    .some((handle) => handle.status === 'running');
  if (backgroundRunning || deps.pendingReports.count(threadId) > 0) {
    return true;
  }
  if (deps.orgId !== undefined && deps.terminalSessions !== undefined) {
    const jobs = deps.terminalSessions.jobRegistry().list({ orgId: deps.orgId });
    return jobs.some(
      (job) => job.threadId === threadId && job.status === 'running' && job.notifyOnExit === true,
    );
  }
  return false;
}

async function queuedCountOf(deps: ThreadCacheEvictionDeps, threadId: string): Promise<number> {
  if (deps.queuedCount !== undefined) {
    return await deps.queuedCount(threadId);
  }
  if (deps.orgId === undefined || deps.persistence === undefined) {
    return 0;
  }
  return (await listQueuedThreadMessages(deps.persistence, deps.orgId, threadId)).length;
}

export function createThreadCacheEvictor(deps: ThreadCacheEvictionDeps): ThreadCacheEvictor {
  const pending = new Set<string>();
  const run = (threadId: string): void => {
    void evictThreadCachesIfIdle(deps, threadId).then(
      (evicted) => {
        if (evicted) {
          pending.delete(threadId);
        }
      },
      () => undefined,
    );
  };
  return {
    schedule(threadId) {
      pending.add(threadId);
      run(threadId);
    },
    sweep() {
      for (const threadId of [...pending]) {
        run(threadId);
      }
    },
  };
}

export function createThreadCacheActivity(deps: ThreadCacheEvictionDeps): {
  evictor: ThreadCacheEvictor;
  markBusy: (threadId: string) => void;
  unmarkBusy: (threadId: string) => void;
  withBusy: <T>(threadId: string, work: () => Promise<T>) => Promise<T>;
} {
  const busy = new Map<string, number>();
  const markBusy = (threadId: string): void => {
    busy.set(threadId, (busy.get(threadId) ?? 0) + 1);
  };
  const unmarkBusy = (threadId: string): void => {
    const next = (busy.get(threadId) ?? 1) - 1;
    if (next <= 0) {
      busy.delete(threadId);
    } else {
      busy.set(threadId, next);
    }
  };
  const evictor = createThreadCacheEvictor({
    ...deps,
    isBusy: (threadId) => (busy.get(threadId) ?? 0) > 0,
  });
  const withBusy = async <T>(threadId: string, work: () => Promise<T>): Promise<T> => {
    markBusy(threadId);
    try {
      return await work();
    } finally {
      unmarkBusy(threadId);
    }
  };
  return { evictor, markBusy, unmarkBusy, withBusy };
}
