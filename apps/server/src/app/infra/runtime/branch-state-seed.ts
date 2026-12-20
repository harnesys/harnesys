import type {
  MessageSource,
  RunEventStore,
  RunLifecycleStore,
  RuntimeState,
  SessionEvent,
} from 'harnesys';
import { InMemoryRuntimeState, rebuildThreadMessages, stampMessageSource } from 'harnesys';
import { collectInheritedEvents, seedMessagesFromEvents } from '../../domain/thread/fork-logs.ts';
import type { ThreadRecord } from '../../domain/thread/thread.ts';
import type { GroupHistoryCoverage } from '../../domain/thread/thread-policy.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import {
  latestDeliveredThreadMessage,
  type QueuedThreadMessage,
} from '../org-sqlite/thread-message-queue.store.ts';
import type { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { sliceThreadHistory, threadSliceOptsOf } from './thread-history-slice.ts';
import { threadSessionKey } from './thread-session-key.ts';
import type { ThreadSessionRef } from './wait-ticker.ts';

const groupHistory = new WeakMap<RuntimeState, GroupHistoryCoverage>();

export function groupHistoryCoverageOf(state: RuntimeState): GroupHistoryCoverage | undefined {
  return groupHistory.get(state);
}

export interface BranchSeedDeps {
  orgId: string;
  persistence?: PersistenceProvider;
  sessions: Map<string, ThreadSessionRef>;
  threads: ThreadRepositoryPort;
  events: RunEventStore;
  lifecycle: RunLifecycleStore;
  stateFactory?: (
    threadId: string,
    runId: string | null,
    sessionId: string,
  ) => InMemoryRuntimeState;
}

export function createBranchSeed(deps: BranchSeedDeps) {
  const stateOf = (threadId: string): InMemoryRuntimeState =>
    deps.stateFactory?.(threadId, null, threadId) ?? new InMemoryRuntimeState(threadId);
  return {
    seededThreadState(threadId: string, agentId?: string): Promise<InMemoryRuntimeState> {
      const key = threadSessionKey(threadId, agentId);
      const existing = deps.sessions.get(key);
      if (existing) {
        return reseedIfEmpty(threadId, existing.state, agentId);
      }
      const state = stateOf(threadId);
      deps.sessions.set(key, { state });
      return seedBranchState(threadId, state, null, agentId).then(() => state);
    },
    async seededRunState(
      threadId: string,
      runId: string | null,
      agentId?: string,
    ): Promise<InMemoryRuntimeState> {
      const sessionId = await runSessionId(threadId, runId);
      const state =
        deps.stateFactory?.(threadId, runId, sessionId) ?? new InMemoryRuntimeState(sessionId);
      await seedBranchState(threadId, state, runId, agentId);
      return state;
    },
    seedBranchState(threadId: string, state: RuntimeState, agentId?: string): Promise<void> {
      return seedBranchState(threadId, state, null, agentId);
    },
  };

  async function runSessionId(threadId: string, runId: string | null): Promise<string> {
    if (runId === null) {
      return threadId;
    }
    const run = await deps.lifecycle.get(runId).catch(() => null);
    return run?.parentRunId !== undefined ? `${threadId}:${runId}` : threadId;
  }

  function reseedIfEmpty(
    threadId: string,
    state: InMemoryRuntimeState,
    agentId?: string,
  ): Promise<InMemoryRuntimeState> {
    return state.load().then((snapshot) => {
      if (snapshot !== null) {
        return state;
      }
      return seedBranchState(threadId, state, null, agentId).then(() => state);
    });
  }

  async function seedBranchState(
    threadId: string,
    state: RuntimeState,
    runId: string | null,
    agentId?: string,
  ): Promise<void> {
    if ((await state.load()) !== null) {
      return;
    }
    const thread = await deps.threads.findById(deps.orgId, threadId);
    if (!thread) {
      return;
    }
    if (thread.kind === 'group') {
      await seedGroupState(thread, state, runId, agentId);
      return;
    }
    if (thread.parentThreadId && thread.forkAt) {
      await seedForkState(threadId, state, thread.parentThreadId, thread.forkAt);
      return;
    }
    await seedReplayState(thread, state, runId);
  }

  async function activeRunIdOf(threadId: string): Promise<string | null> {
    const active = await deps.lifecycle.activeByThread(threadId).catch(() => null);
    return active?.runId ?? null;
  }

  async function seedGroupState(
    thread: ThreadRecord,
    state: RuntimeState,
    runId: string | null,
    agentId?: string,
  ): Promise<void> {
    if (!deps.persistence) {
      return;
    }
    const trigger = agentId
      ? await latestDeliveredThreadMessage(deps.persistence, deps.orgId, thread.id, agentId)
      : null;
    const before = trigger?.threadSeq ?? thread.lastThreadSeq + 1;
    const activeRunId = await activeRunIdOf(thread.id);
    const events = await deps.events.listByThread(thread.id);
    const opts = { ...threadSliceOptsOf(thread, activeRunId), beforeThreadSeq: before };
    const sliced = sliceThreadHistory(events, opts);
    recordGroupHistory(state, events, sliced, { before, hasTrigger: trigger !== null });
    const coords: MessageSource[] = [];
    const messages = rebuildThreadMessages(sliced, {
      activeRunId,
      speakerAttribution: true,
      messageSrcCoords: coords,
    });
    stampSeedMessages(messages, coords);
    const initialInput = trigger ? triggerInputOf(trigger) : null;
    if (messages.length === 0 && initialInput === null) {
      return;
    }
    await commitSeed(state, messages, runId, initialInput);
  }

  async function seedForkState(
    threadId: string,
    state: RuntimeState,
    parentThreadId: string,
    forkAt: string,
  ): Promise<void> {
    const inherited = await collectInheritedEvents(
      (id) => deps.events.listByThread(id),
      (id) => deps.threads.findById(deps.orgId, id),
      { id: threadId, parentThreadId, forkAt },
    );
    const messages = seedMessagesFromEvents(inherited);
    if (messages.length === 0) {
      return;
    }
    await commitSeed(state, messages, null, null);
  }

  async function seedReplayState(
    thread: ThreadRecord,
    state: RuntimeState,
    runId: string | null,
  ): Promise<void> {
    const activeRunId = await activeRunIdOf(thread.id);
    const events = await deps.events.listByThread(thread.id);
    const sliced = sliceThreadHistory(events, threadSliceOptsOf(thread, activeRunId));
    const coords: MessageSource[] = [];
    const messages = rebuildThreadMessages(sliced, {
      activeRunId,
      messageSrcCoords: coords,
    });
    stampSeedMessages(messages, coords);
    if (messages.length === 0 && runId === null) {
      return;
    }
    await commitSeed(state, messages, runId, null);
  }

  function stampSeedMessages(messages: unknown[], coords: MessageSource[]): void {
    for (let index = 0; index < messages.length; index += 1) {
      stampMessageSource(messages[index], coords[index] ?? null);
    }
  }

  async function commitSeed(
    state: RuntimeState,
    messages: unknown[],
    runId: string | null,
    initialInput: unknown,
  ): Promise<void> {
    await state.commit(
      {
        sessionId: state.sessionId,
        runId: runId ?? crypto.randomUUID(),
        definitionHash: '',
        planHash: '',
        sequence: 0,
        status: 'idle',
        runtimeVersion: 'seed',
        initialInput,
        state: { messages },
        cursor: { nodes: {} },
      },
      [],
      { kind: 'recorded', sequence: 0 },
    );
  }
}

interface GroupHistorySeed {
  before: number;
  hasTrigger: boolean;
}

function triggerInputOf(trigger: QueuedThreadMessage) {
  return {
    text: trigger.text,
    ...(trigger.attachments && trigger.attachments.length > 0
      ? { attachments: trigger.attachments }
      : {}),
    ...(trigger.quote ? { quote: trigger.quote } : {}),
  };
}

function recordGroupHistory(
  state: RuntimeState,
  events: readonly SessionEvent[],
  sliced: readonly SessionEvent[],
  seed: GroupHistorySeed,
): void {
  const visible = conversationalCount(sliced) + (seed.hasTrigger ? 1 : 0);
  const complete = conversationalCount(sliced) === conversationalCount(events, seed.before);
  groupHistory.set(state, { visible, complete });
}

function conversationalCount(events: readonly SessionEvent[], untilSeq?: number): number {
  let count = 0;
  for (const event of events) {
    if (event.conversational !== true) {
      continue;
    }
    if (untilSeq !== undefined && !(event.threadSeq !== undefined && event.threadSeq < untilSeq)) {
      continue;
    }
    count += 1;
  }
  return count;
}
