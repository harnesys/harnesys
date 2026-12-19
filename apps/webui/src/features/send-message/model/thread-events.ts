import type { EventsWatchThreadEventsFrame, SessionEvent } from '@harnesys/studio-shared';
import { useAgentStore } from '@/entities/agent';
import { useActiveOrgStore, useOrgActivityStore } from '@/entities/org-machine';
import { hasPendingAppend, isThreadOpen, useSessionStore } from '@/entities/session';
import { useThreadStore } from '@/entities/thread';
import { type RefreshThreadOptions, refreshThread } from '@/features/desk/model/refresh-thread';
import { useThreadQueueStore } from '@/features/message-queue';
import { playNotifySound } from '@/shared/lib/notification-sound';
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
  const thread = useThreadStore.getState().byId(threadId);
  if (!thread || (thread.orgId !== undefined && thread.orgId !== frame.orgId)) {
    return;
  }
  for (const event of frame.events ?? []) {
    try {
      applyEvent(threadId, event, frame.orgId, options);
    } catch (error) {
      trace('thread-events', `apply failed ${event.type}`, error);
    }
  }
}

export async function resyncThreadEvents(orgId: string): Promise<void> {
  const session = useSessionStore.getState();
  const openIds = new Set([
    ...session.mountedThreads,
    ...(session.focusedThreadId === null ? [] : [session.focusedThreadId]),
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
