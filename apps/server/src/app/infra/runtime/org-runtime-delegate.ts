// biome-ignore-all lint/style/noExcessiveLinesPerFile: delegation controller keeps spawn/send/stop/history/report wiring together
import type { Logger } from '@harnesys/brix';
import { type RunEnvironment, RunEnvironmentSchema } from '@harnesys/contracts';
import { BACKGROUND_AGENT_ORIGIN } from '@harnesys/studio-shared';
import {
  type DelegateHistoryInput,
  type DelegateHistoryResult,
  type DelegateRetryInput,
  type DelegateRetryResult,
  type DelegateSendInput,
  type DelegateSendResult,
  type DelegateSpawnInput,
  type DelegateSpawnResult,
  type DelegateStopInput,
  type DelegateStopResult,
  type PendingSessionEvent,
  RUN_NON_TERMINAL,
  type RunEventStore,
  type RunLifecycleStore,
  type RunRecord,
  rebuildThreadMessages,
} from 'harnesys';
import type { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type {
  EnqueueLocalThreadMessageInput,
  EnqueueLocalThreadMessageResult,
  ThreadQueueDrainResult,
  ThreadWorkState,
} from '../../domain/thread/local-executor.port.ts';
import { SUBAGENT_THREAD_KIND, type ThreadRecord } from '../../domain/thread/thread.ts';
import type { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import type { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import {
  enqueueThreadMessage,
  listQueuedThreadMessages,
  markThreadMessageDelivered,
} from '../org-sqlite/thread-message-queue.store.ts';
import type { OrgStoreScope } from './org-runtime.types.ts';
import {
  type DelegationMeta,
  delegateReportTextOf,
  delegationOf,
  runOutcomeOf,
} from './org-runtime-delegate-report.ts';
import {
  createChildThread,
  prepareSpawn,
  type SpawnPrepared,
} from './org-runtime-delegate-spawn.ts';
import type { PendingThreadReports } from './pending-thread-reports.ts';

export { delegateReportTextOf, delegationOf } from './org-runtime-delegate-report.ts';

export interface DelegationControl {
  spawn(input: DelegateSpawnInput): Promise<DelegateSpawnResult | { ok: false; error: string }>;
  send(input: DelegateSendInput): Promise<DelegateSendResult | { ok: false; error: string }>;
  history(
    input: DelegateHistoryInput,
  ): Promise<DelegateHistoryResult | { ok: false; error: string }>;
  retry(input: DelegateRetryInput): Promise<DelegateRetryResult | { ok: false; error: string }>;
  stop(input: DelegateStopInput): Promise<DelegateStopResult | { ok: false; error: string }>;
  stopThread(
    parentThreadId: string,
    childThreadId: string,
  ): Promise<DelegateStopResult | { ok: false; error: string }>;
  onRunSettled(record: RunRecord): Promise<void>;
}

export interface DelegationControlDeps extends OrgStoreScope {
  threads: Pick<ThreadRepositoryPort, 'findById' | 'insert' | 'patch'>;
  threadMembers: Pick<ThreadMemberRepositoryPort, 'ensure'>;
  actors: Pick<ActorDirectoryPort, 'findByRef' | 'create'>;
  agents: Pick<AgentRegistryPort, 'findById'>;
  events: Pick<RunEventStore, 'listByThread' | 'listByRun' | 'appendForThread'>;
  lifecycle: Pick<RunLifecycleStore, 'activeByThread' | 'get'>;
  send: (input: {
    threadId: string;
    agentId: string;
    text: string;
    origin: string;
    mode?: string;
    environment?: RunEnvironment;
    author?: {
      provider: string;
      providerUserId: string;
      displayName: string;
    };
  }) => Promise<{ runId: string }>;
  enqueueMessage: (
    input: EnqueueLocalThreadMessageInput,
  ) => Promise<EnqueueLocalThreadMessageResult>;
  drain: (threadId: string) => Promise<ThreadQueueDrainResult>;
  truncateThread: (threadId: string, threadSeq: number) => Promise<unknown>;
  stopRun: (runId: string, reason?: string) => Promise<void>;
  kick: () => void;
  threadWorkState: (threadId: string) => Promise<ThreadWorkState>;
  pendingReports: PendingThreadReports;
  logger?: Logger;
}

function parseEnvironment(json: string | undefined): RunEnvironment | undefined {
  if (json === undefined) {
    return undefined;
  }
  try {
    const parsed = RunEnvironmentSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createOrgDelegationControl(deps: DelegationControlDeps): DelegationControl {
  const replacingRuns = new Set<string>();

  async function childThreadOf(
    parentThreadId: string,
    targetThreadId: string,
  ): Promise<{ thread: ThreadRecord; meta: DelegationMeta } | { error: string }> {
    const thread = await deps.threads.findById(deps.orgId, targetThreadId);
    if (!thread) {
      return { error: `unknown child thread: "${targetThreadId}"` };
    }
    const meta = delegationOf(thread);
    if (meta === null || meta.parentThreadId !== parentThreadId) {
      return { error: `thread "${targetThreadId}" is not a child thread of this thread` };
    }
    return { thread, meta };
  }

  async function rememberSpawnRun(
    thread: ThreadRecord,
    parentRunId: string | undefined,
  ): Promise<ThreadRecord> {
    if (parentRunId === undefined) {
      return thread;
    }
    const meta = delegationOf(thread);
    if (meta === null || meta.parentRunId === parentRunId) {
      return thread;
    }
    const metadata = {
      ...thread.metadata,
      delegation: { ...meta, parentRunId },
    };
    try {
      return await deps.threads.patch(deps.orgId, thread.id, { metadata });
    } catch (error) {
      deps.logger
        ?.child('delegate')
        .warn({ error, threadId: thread.id, parentRunId }, 'delegate spawn run update failed');
      return thread;
    }
  }

  async function queueMessage(threadId: string, agentId: string, text: string): Promise<void> {
    await deps.enqueueMessage({
      threadId,
      text,
      origin: 'agent',
      targetAgentIds: [agentId],
    });
  }

  async function appendMarker(
    parentThreadId: string,
    runId: string,
    event: PendingSessionEvent,
  ): Promise<void> {
    try {
      await deps.events.appendForThread(parentThreadId, runId, [event]);
    } catch (error) {
      deps.logger
        ?.child('delegate')
        .warn({ error, parentThreadId, runId }, 'delegate feed marker append failed');
    }
  }

  async function stopChild(
    parentThreadId: string,
    targetThreadId: string,
  ): Promise<DelegateStopResult | { ok: false; error: string }> {
    const found = await childThreadOf(parentThreadId, targetThreadId);
    if ('error' in found) {
      return { ok: false, error: found.error };
    }
    const active = await deps.lifecycle.activeByThread(found.thread.id);
    if (active === null) {
      return { ok: false, error: `child thread "${found.thread.id}" has no active run` };
    }
    await dropQueuedMessages(deps, found.thread.id);
    await deps.stopRun(active.runId, 'stopped from parent thread');
    return { ok: true, threadId: found.thread.id, runId: active.runId };
  }

  async function startSpawnedChild(
    prepared: SpawnPrepared,
    input: DelegateSpawnInput,
    threadId: string,
  ): Promise<{ ok: true; runId: string } | { ok: false; error: string }> {
    const environment = parseEnvironment(prepared.environmentJson);
    if (input.runId !== undefined) {
      // Append the spawn marker before starting the child run so a fast
      // child settle can never write its completion marker ahead of it.
      await appendMarker(prepared.parent.id, input.runId, {
        type: 'agent.spawned',
        agentId: prepared.target.id,
        agentName: prepared.target.name,
        spawnId: threadId,
        taskInput: input.text,
        delegated: true,
      });
    }
    try {
      const accepted = await deps.send({
        threadId,
        agentId: prepared.target.id,
        text: input.text,
        origin: 'agent',
        author: {
          provider: 'agent',
          providerUserId: input.agentId,
          displayName: prepared.parentAgentName ?? input.agentId,
        },
        ...(input.modeId === undefined ? {} : { mode: input.modeId }),
        ...(environment === undefined ? {} : { environment }),
      });
      return { ok: true, runId: accepted.runId };
    } catch (error) {
      if (input.runId !== undefined) {
        await appendMarker(prepared.parent.id, input.runId, {
          type: 'agent.failed',
          agentId: prepared.target.id,
          agentName: prepared.target.name,
          spawnId: threadId,
          delegated: true,
          code: 'spawn_failed',
          message: errorText(error).slice(0, 500),
        });
      }
      return { ok: false, error: errorText(error) };
    }
  }

  return {
    async spawn(input) {
      if (!input.threadId || !input.agentId) {
        return { ok: false, error: 'run context is unavailable' };
      }
      const prepared = await prepareSpawn(deps, input);
      if ('error' in prepared) {
        return { ok: false, error: prepared.error };
      }
      const threadId = await createChildThread(deps, input, prepared);
      const started = await startSpawnedChild(prepared, input, threadId);
      if (!started.ok) {
        return started;
      }
      return {
        ok: true,
        threadId,
        runId: started.runId,
        agentId: prepared.target.id,
        agentName: prepared.target.name,
      };
    },

    // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: idle send vs busy queue fallback and feed marker branches
    async send(input) {
      if (!input.threadId || !input.agentId) {
        return { ok: false, error: 'run context is unavailable' };
      }
      const found = await childThreadOf(input.threadId, input.targetThreadId);
      if ('error' in found) {
        return { ok: false, error: found.error };
      }
      if ((await deps.lifecycle.activeByThread(found.thread.id)) !== null) {
        await queueMessage(found.thread.id, found.meta.agentId, input.text);
        return { ok: true, threadId: found.thread.id, queued: true };
      }
      const environment = parseEnvironment(found.meta.environmentJson);
      await rememberSpawnRun(found.thread, input.runId);
      try {
        const accepted = await deps.send({
          threadId: found.thread.id,
          agentId: found.meta.agentId,
          text: input.text,
          origin: 'agent',
          author: {
            provider: 'agent',
            providerUserId: found.meta.parentAgentId,
            displayName: found.meta.parentAgentName ?? found.meta.parentAgentId,
          },
          ...(environment === undefined ? {} : { environment }),
        });
        if (input.runId !== undefined) {
          await appendMarker(input.threadId, input.runId, {
            type: 'agent.spawned',
            agentId: found.meta.agentId,
            ...(found.meta.agentName === undefined ? {} : { agentName: found.meta.agentName }),
            spawnId: found.thread.id,
            taskInput: input.text,
            delegated: true,
          });
        }
        return { ok: true, threadId: found.thread.id, runId: accepted.runId };
      } catch (error) {
        if ((error as { code?: unknown }).code !== 'thread_busy') {
          return { ok: false, error: errorText(error) };
        }
        await queueMessage(found.thread.id, found.meta.agentId, input.text);
        return { ok: true, threadId: found.thread.id, queued: true };
      }
    },

    async history(input) {
      if (!input.threadId || !input.agentId) {
        return { ok: false, error: 'run context is unavailable' };
      }
      const found = await childThreadOf(input.threadId, input.targetThreadId);
      if ('error' in found) {
        return { ok: false, error: found.error };
      }
      const events = await deps.events.listByThread(found.thread.id);
      const all = rebuildThreadMessages(events);
      const limit = input.limit ?? 20;
      const messages = limit > 0 ? all.slice(-limit) : all;
      return {
        ok: true,
        threadId: found.thread.id,
        agentId: found.meta.agentId,
        messages,
        total: all.length,
        hasMore: all.length > messages.length,
      };
    },

    // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: stop active run, truncate last message and restart branches
    async retry(input) {
      if (!input.threadId || !input.agentId) {
        return { ok: false, error: 'run context is unavailable' };
      }
      const found = await childThreadOf(input.threadId, input.targetThreadId);
      if ('error' in found) {
        return { ok: false, error: found.error };
      }
      const active = await deps.lifecycle.activeByThread(found.thread.id);
      if (active !== null) {
        replacingRuns.add(active.runId);
        await dropQueuedMessages(deps, found.thread.id);
        try {
          await deps.stopRun(active.runId, 'replaced by parent thread retry');
        } catch (error) {
          replacingRuns.delete(active.runId);
          return { ok: false, error: errorText(error) };
        }
      }
      const events = await deps.events.listByThread(found.thread.id);
      const lastUser = [...events]
        .reverse()
        .find(
          (event) =>
            event.type === 'user' &&
            event.threadSeq !== undefined &&
            event.origin !== BACKGROUND_AGENT_ORIGIN,
        );
      if (lastUser === undefined || lastUser.threadSeq === undefined) {
        return {
          ok: false,
          error: `child thread "${found.thread.id}" has no user message to replace`,
        };
      }
      const replacedThreadSeq = lastUser.threadSeq;
      try {
        await deps.truncateThread(found.thread.id, replacedThreadSeq);
      } catch (error) {
        return { ok: false, error: errorText(error) };
      }
      const environment = parseEnvironment(found.meta.environmentJson);
      await rememberSpawnRun(found.thread, input.runId);
      try {
        const accepted = await deps.send({
          threadId: found.thread.id,
          agentId: found.meta.agentId,
          text: input.text,
          origin: 'agent',
          author: {
            provider: 'agent',
            providerUserId: found.meta.parentAgentId,
            displayName: found.meta.parentAgentName ?? found.meta.parentAgentId,
          },
          ...(environment === undefined ? {} : { environment }),
        });
        if (input.runId !== undefined) {
          await appendMarker(input.threadId, input.runId, {
            type: 'agent.spawned',
            agentId: found.meta.agentId,
            ...(found.meta.agentName === undefined ? {} : { agentName: found.meta.agentName }),
            spawnId: found.thread.id,
            taskInput: input.text,
            delegated: true,
          });
        }
        return {
          ok: true,
          threadId: found.thread.id,
          runId: accepted.runId,
          replacedThreadSeq,
        };
      } catch (error) {
        return { ok: false, error: errorText(error) };
      }
    },

    async stop(input) {
      if (!input.threadId || !input.agentId) {
        return { ok: false, error: 'run context is unavailable' };
      }
      return await stopChild(input.threadId, input.targetThreadId);
    },

    async stopThread(parentThreadId, childThreadId) {
      return await stopChild(parentThreadId, childThreadId);
    },

    // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: settle report dedupe, quiet check and feed marker branches
    async onRunSettled(record) {
      if (RUN_NON_TERMINAL.includes(record.status)) {
        return;
      }
      if (replacingRuns.delete(record.runId)) {
        return;
      }
      const thread = await deps.threads
        .findById(deps.orgId, record.threadId)
        .catch(() => undefined);
      if (!thread || thread.kind !== SUBAGENT_THREAD_KIND) {
        return;
      }
      const meta = delegationOf(thread);
      if (meta === null || !(await childThreadQuiet(deps, thread.id))) {
        return;
      }
      const events = await deps.events.listByRun(record.runId).catch(() => []);
      const outcome = runOutcomeOf(record, events);
      const text = delegateReportTextOf({
        threadId: thread.id,
        agentId: meta.agentId,
        ...(meta.agentName === undefined ? {} : { agentName: meta.agentName }),
        status: outcome.status,
        body: outcome.body,
      });
      const pending = reportToParent(deps, meta, record.runId, text).catch((error: unknown) => {
        deps.logger
          ?.child('delegate')
          .warn(
            { error, threadId: thread.id, parentThreadId: meta.parentThreadId },
            'delegate report enqueue failed',
          );
        return false;
      });
      deps.pendingReports.track(meta.parentThreadId, pending);
      const queued = await pending;
      if (queued && meta.parentRunId !== undefined) {
        await appendMarker(
          meta.parentThreadId,
          meta.parentRunId,
          outcome.status === 'finished'
            ? {
                type: 'agent.completed',
                agentId: meta.agentId,
                ...(meta.agentName === undefined ? {} : { agentName: meta.agentName }),
                spawnId: thread.id,
                delegated: true,
              }
            : {
                type: 'agent.failed',
                agentId: meta.agentId,
                ...(meta.agentName === undefined ? {} : { agentName: meta.agentName }),
                spawnId: thread.id,
                delegated: true,
                code: record.status,
                message: outcome.body.slice(0, 500),
              },
        );
      }
    },
  };
}

async function dropQueuedMessages(deps: DelegationControlDeps, threadId: string): Promise<void> {
  const now = new Date().toISOString();
  for (const item of await listQueuedThreadMessages(deps.persistence, deps.orgId, threadId)) {
    await markThreadMessageDelivered(deps.persistence, deps.orgId, item.itemId, now);
  }
}

async function childThreadQuiet(deps: DelegationControlDeps, threadId: string): Promise<boolean> {
  const work = await deps.threadWorkState(threadId).catch(() => null);
  return (
    work === null ||
    (work.activeRunId === null &&
      work.runningSubagents === 0 &&
      work.runningBackgroundJobs === 0 &&
      work.queuedMessages === 0 &&
      work.pendingReports === 0)
  );
}

async function reportToParent(
  deps: DelegationControlDeps,
  meta: DelegationMeta,
  runId: string,
  text: string,
): Promise<boolean> {
  const queued = await enqueueThreadMessage(deps.transactions, deps.persistence, deps.orgId, {
    threadId: meta.parentThreadId,
    text,
    origin: BACKGROUND_AGENT_ORIGIN,
    targetAgentIds: [meta.parentAgentId],
    clientEventId: `delegate-report:${runId}`,
  });
  if (queued.duplicate || queued.itemIds.length === 0) {
    return false;
  }
  const drained = await deps.drain(meta.parentThreadId);
  if (drained.status === 'busy') {
    deps.kick();
  }
  return true;
}
