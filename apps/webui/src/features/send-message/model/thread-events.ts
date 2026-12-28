import type {
  EventsWatchThreadEventsFrame,
  SessionEvent,
  ThreadSummary,
} from '@harnesys/studio-shared';
import { useAgentStore } from '@/entities/agent';
import { useActiveOrgStore, useOrgActivityStore } from '@/entities/org-machine';
import { hasPendingAppend, isThreadOpen, useSessionStore } from '@/entities/session';
import { useThreadStore } from '@/entities/thread';
import { type RefreshThreadOptions, refreshThread } from '@/features/desk/model/refresh-thread';
import { useThreadQueueStore } from '@/features/message-queue';
import { playNotifySound } from '@/shared/lib/notification-sound';
import { getActiveQueryClient } from '@/shared/lib/query-client';
import { trace } from '@/shared/lib/trace';
import { duplicateDelivery } from './delivery';

export interface DispatchThreadEventsOptions {
  quiet?: boolean;
}

export function dispatchThreadEvents(
  frame: EventsWatchThreadEventsFrame,
  options?: DispatchThreadEventsOptions,
): void {
  const threadId = frame.threadId;
  if (!threadId) {
    return;
  }
  const events = frame.events ?? [];
  // Sidebar workflow threads are not held in the thread store, so their cached
  // summaries must be patched before the store lookup can drop the frame.
  patchCachedThreadRunState(threadId, frame.orgId, events);
  const thread = useThreadStore.getState().byId(threadId);
  if (!thread || (thread.orgId !== undefined && thread.orgId !== frame.orgId)) {
    return;
  }
  for (const event of events) {
    try {
      applyEvent(threadId, event, frame.orgId, options);
    } catch (error) {
      trace('thread-events', `apply failed ${event.type}`, error);
    }
  }
}

function patchCachedThreadRunState(
  threadId: string,
  orgId: string,
  events: readonly SessionEvent[],
): void {
  const queryClient = getActiveQueryClient();
  if (!queryClient || events.length === 0) {
    return;
  }
  const lifecycle = events.filter(
    (event) =>
      event.type === 'run.started' ||
      event.type === 'run.completed' ||
      event.type === 'run.failed' ||
      event.type === 'run.cancelled',
  );
  if (lifecycle.length === 0) {
    return;
  }
  queryClient.setQueriesData<ThreadSummary[]>({ queryKey: ['desk', 'threads', orgId] }, (items) => {
    if (!Array.isArray(items)) {
      return items;
    }
    let changed = false;
    const next = items.map((item) => {
      if (item.id !== threadId) {
        return item;
      }
      let activeRun = item.activeRun;
      for (const event of lifecycle) {
        if (event.type === 'run.started' && event.runId) {
          activeRun =
            activeRun?.runId === event.runId
              ? { ...activeRun, status: 'running' }
              : { runId: event.runId, status: 'running' };
        } else if (
          event.type === 'run.completed' ||
          event.type === 'run.failed' ||
          event.type === 'run.cancelled'
        ) {
          activeRun = null;
        }
      }
      if (activeRun === item.activeRun) {
        return item;
      }
      changed = true;
      return { ...item, activeRun };
    });
    return changed ? next : items;
  });
}

export async function resyncThreadEvents(orgId: string): Promise<void> {
  const session = useSessionStore.getState();
  const openIds = new Set([
    ...session.mountedThreads,
    ...(session.focusedThreadId === null ? [] : [session.focusedThreadId]),
    // A run that survived an SSE gap keeps its optimistic active state until
    // the stream resyncs; reconcile it even when the thread is backgrounded.
    ...Object.keys(session.activeRuns),
  ]);
  const threadIds = useThreadStore
    .getState()
    .items.filter(
      (thread) =>
        openIds.has(thread.id) &&
        thread.orgId === orgId &&
        session.history[thread.id] !== undefined,
    )
    .map((thread) => thread.id);
  await Promise.all(threadIds.map((threadId) => reconcileThread(threadId, { force: true })));
}

function isDuplicate(threadId: string, event: SessionEvent): boolean {
  const { runId, seq } = event;
  const ceiling = useSessionStore.getState().seqCeil[threadId];
  return duplicateDelivery({
    runId,
    seq,
    appliedCeiling: (runId === undefined ? undefined : ceiling?.[runId]) ?? 0,
    queued: hasPendingAppend(threadId, runId, seq),
  });
}

function applyEvent(
  threadId: string,
  event: SessionEvent,
  orgId: string | undefined,
  options?: DispatchThreadEventsOptions,
): void {
  const session = useSessionStore.getState();
  if (isDuplicate(threadId, event)) {
    if (event.type === 'user') {
      handleUserEvent(threadId, event);
    }
    return;
  }
  session.appendEvent(threadId, event);
  handleFollowUps(threadId, event, orgId, options);
}

function handleFollowUps(
  threadId: string,
  event: SessionEvent,
  orgId: string | undefined,
  options?: DispatchThreadEventsOptions,
): void {
  if (event.type === 'run.started') {
    handleRunStarted(threadId, event);
  } else if (
    event.type === 'run.completed' ||
    event.type === 'run.failed' ||
    event.type === 'run.cancelled'
  ) {
    handleTerminal(threadId, event, orgId, options);
  } else if (event.type === 'user') {
    const candidate = event as { clientEventId?: string };
    if (candidate.clientEventId) {
      handleUserEvent(threadId, event);
    }
  } else if (event.type === 'ask') {
    useThreadStore.getState().markUnread(threadId);
  } else if (event.type === 'agent.handoff' && event.agentId) {
    patchThreadCurrentAgent(threadId, event.agentId);
  }
}

function handleRunStarted(threadId: string, event: SessionEvent): void {
  const session = useSessionStore.getState();
  if (event.runId) {
    if (session.activeRuns[threadId]) {
      session.setRunId(threadId, event.runId);
    } else {
      session.startRun(threadId, new AbortController(), event.runId);
    }
  }
  if (event.runId) {
    useThreadStore.getState().markUnread?.(threadId);
  }
}

function handleTerminal(
  threadId: string,
  event: SessionEvent,
  orgId: string | undefined,
  options?: DispatchThreadEventsOptions,
): void {
  if (isSpawnTerminal(threadId, event)) {
    return;
  }
  const session = useSessionStore.getState();
  if (event.runId) {
    session.finishRun(threadId, event.runId);
  } else {
    session.finishRun(threadId);
  }
  if (isThreadOpen(threadId)) {
    void reconcileThread(threadId);
  }
  const viewing = useThreadStore.getState().isViewingAtEnd?.(threadId) ?? false;
  if (orgId && orgId !== useActiveOrgStore.getState().orgId) {
    useOrgActivityStore.getState().bump(orgId, 1);
  } else {
    maybeMarkUnread(threadId);
  }
  if (!options?.quiet) {
    playNotifySound({ kind: 'thread-finished', threadId, viewing });
  }
}

function isSpawnTerminal(threadId: string, event: SessionEvent): boolean {
  if (event.runId === undefined) {
    return false;
  }
  const spawns = useSessionStore.getState().feeds[threadId]?.spawns;
  return spawns?.some((spawn) => spawn.spawnId === event.runId) ?? false;
}

function handleUserEvent(threadId: string, event: SessionEvent): void {
  const candidate = event as { clientEventId?: string };
  if (!candidate.clientEventId) {
    return;
  }
  useThreadQueueStore.getState().discardDelivered(threadId, candidate.clientEventId);
  maybeMarkUnread(threadId);
}

export async function reconcileThread(
  threadId: string,
  options?: RefreshThreadOptions,
): Promise<void> {
  try {
    await refreshThread(threadId, options);
  } catch (error) {
    trace('thread-events', 'reconcile failed', error instanceof Error ? error.message : error);
  }
}

function patchThreadCurrentAgent(threadId: string, agentId: string): void {
  const thread = useThreadStore.getState().byId(threadId);
  if (!thread || thread.agentId === agentId) {
    return;
  }
  const agent = useAgentStore.getState().byId(agentId);
  if (agent?.parentId) {
    return;
  }
  useThreadStore.getState().upsert({ ...thread, agentId });
}

export function maybeMarkUnread(threadId: string): void {
  const viewing = useThreadStore.getState().isViewingAtEnd?.(threadId) ?? false;
  if (viewing) {
    return;
  }
  useThreadStore.getState().markUnread(threadId);
}
