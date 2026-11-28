import type { Logger } from '@harnesys/brix';
import type { RunAcceptedResponse } from '@harnesys/contracts';
import {
  RUN_NON_TERMINAL,
  type RunLifecycleStore,
  type SessionHandle,
  type SteerMessage,
} from 'harnesys';
import type { ThreadQueueDrainResult } from '../../domain/thread/local-executor.port.ts';
import { ThreadValidationException } from '../../domain/thread/thread.error.ts';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import {
  clearThreadMessageDelivered,
  listQueuedThreadMessages,
  listUndeliveredQueueThreadIds,
  listUndeliveredRunMessages,
  listUndeliveredThreadMessages,
  markThreadMessageDelivered,
  type QueuedThreadMessage,
} from '../org-sqlite/thread-message-queue.store.ts';
import type { SendThreadMessageInput } from './org-runtime-runs.ts';
import { sendThreadMessage } from './org-runtime-runs.ts';

export interface ThreadQueueDrainerDeps {
  db: OrgSqliteDb;
  lifecycle: Pick<RunLifecycleStore, 'activeByThread' | 'get'>;
  send: (input: SendThreadMessageInput) => Promise<RunAcceptedResponse>;
  onDelivered: (item: QueuedThreadMessage, runId: string) => void;
  logger?: Logger;
}

export interface ThreadQueueRuntimeDeps {
  db: OrgSqliteDb;
  lifecycle: RunLifecycleStore;
  sessionFor: (threadId: string, agentId: string) => Promise<SessionHandle>;
  requestedSkills: Map<string, string[]>;
  requestedModes: Map<string, string | undefined>;
  kick: () => void;
  onDelivered: (item: QueuedThreadMessage, runId: string) => void;
  logger?: Logger;
}

export function createThreadQueueDrainer(
  runtime: ThreadQueueRuntimeDeps,
): (threadId: string) => Promise<ThreadQueueDrainResult> {
  const inflight = new Map<string, Promise<ThreadQueueDrainResult>>();
  return (threadId) => {
    const existing = inflight.get(threadId);
    if (existing) {
      return existing;
    }
    const pending = drainThreadMessageQueue(
      {
        db: runtime.db,
        lifecycle: runtime.lifecycle,
        onDelivered: runtime.onDelivered,
        ...(runtime.logger === undefined ? {} : { logger: runtime.logger }),
        send: (input) =>
          sendThreadMessage(
            {
              lifecycle: runtime.lifecycle,
              requestedSkills: runtime.requestedSkills,
              requestedModes: runtime.requestedModes,
              sessionFor: runtime.sessionFor,
              kick: runtime.kick,
            },
            input,
          ),
      },
      threadId,
    ).finally(() => inflight.delete(threadId));
    inflight.set(threadId, pending);
    return pending;
  };
}

export function drainThreadQueueSoon(
  drain: (threadId: string) => Promise<ThreadQueueDrainResult>,
  kick: () => void,
  threadId: string,
): void {
  void drain(threadId)
    .then((result) => {
      if (result.status === 'busy') {
        kick();
      }
    })
    .catch(() => {});
}

export function sweepQueuedThreads(
  db: OrgSqliteDb,
  drain: (threadId: string) => Promise<ThreadQueueDrainResult>,
  kick: () => void,
): void {
  for (const threadId of listUndeliveredQueueThreadIds(db)) {
    drainThreadQueueSoon(drain, kick, threadId);
  }
}

export async function drainThreadMessageQueue(
  deps: ThreadQueueDrainerDeps,
  threadId: string,
): Promise<ThreadQueueDrainResult> {
  const queued = listQueuedThreadMessages(deps.db, threadId);
  for (const item of queued) {
    if (item.targetRunId !== null) {
      if (await steeringTargetIsLive(deps, item.targetRunId)) {
        return { status: 'busy' };
      }
      markThreadMessageDelivered(deps.db, item.itemId, new Date().toISOString());
      continue;
    }
    const active = await deps.lifecycle.activeByThread(threadId);
    if (active !== null) {
      return active.status === 'needs_input'
        ? { status: 'busy', reason: 'pending_ask' }
        : { status: 'busy' };
    }
    const run = await deliverQueuedThreadMessage(deps, item);
    if (run === null) {
      return { status: 'busy' };
    }
    return { status: 'delivered', runId: run };
  }
  return { status: 'empty' };
}

async function steeringTargetIsLive(deps: ThreadQueueDrainerDeps, runId: string): Promise<boolean> {
  const target = await deps.lifecycle.get(runId);
  if (target === null) {
    return false;
  }
  return RUN_NON_TERMINAL.includes(target.status);
}

async function deliverQueuedThreadMessage(
  deps: ThreadQueueDrainerDeps,
  item: QueuedThreadMessage,
): Promise<string | null> {
  const agentId = item.targetAgentId;
  if (agentId === null) {
    clearThreadMessageDelivered(deps.db, item.itemId);
    throw new ThreadValidationException(`queued message has no target agent: ${item.itemId}`);
  }
  markThreadMessageDelivered(deps.db, item.itemId, new Date().toISOString());
  let accepted: RunAcceptedResponse;
  try {
    accepted = await deps.send({
      threadId: item.threadId,
      agentId,
      text: item.text,
      ...(item.attachments ? { attachments: item.attachments } : {}),
      ...(item.origin ? { origin: item.origin } : {}),
      ...(item.clientEventId ? { clientEventId: item.clientEventId } : {}),
      ...(item.mode ? { mode: item.mode } : {}),
      ...(item.quote ? { quote: item.quote } : {}),
      ...(item.threadSeq !== null ? { triggerThreadSeq: item.threadSeq } : {}),
    });
  } catch (error) {
    clearThreadMessageDelivered(deps.db, item.itemId);
    if (isThreadBusyError(error)) {
      return null;
    }
    throw error;
  }
  try {
    deps.onDelivered(item, accepted.runId);
  } catch (error) {
    deps.logger?.warn(
      {
        itemId: item.itemId,
        runId: accepted.runId,
        error: error instanceof Error ? error.message : String(error),
      },
      'deferred post registration failed after delivery',
    );
  }
  return accepted.runId;
}

function isThreadBusyError(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === 'thread_busy';
}

export interface SteeringChannel {
  steer: (threadId: string) => Promise<SteerMessage[]>;
  steerRun: (threadId: string, runId: string) => Promise<SteerMessage[]>;
  ack: (itemIds: string[]) => Promise<void>;
}

export function createSteeringChannel(db: OrgSqliteDb): SteeringChannel {
  return {
    steer: (threadId) => {
      const items = listUndeliveredThreadMessages(db, threadId);
      return Promise.resolve(items.map(steerMessageOf));
    },
    steerRun: (threadId, runId) => {
      const items = listUndeliveredRunMessages(db, threadId, runId);
      return Promise.resolve(items.map(steerMessageOf));
    },
    ack: (itemIds) => {
      const now = new Date().toISOString();
      for (const itemId of itemIds) {
        markThreadMessageDelivered(db, itemId, now);
      }
      return Promise.resolve();
    },
  };
}

function steerMessageOf(item: QueuedThreadMessage): SteerMessage {
  return {
    itemId: item.itemId,
    text: item.text,
    ...(item.attachments && item.attachments.length > 0 ? { attachments: item.attachments } : {}),
    ...(item.quote ? { quote: item.quote } : {}),
    ...(item.origin ? { origin: item.origin } : {}),
    ...(item.clientEventId ? { clientEventId: item.clientEventId } : {}),
  };
}
