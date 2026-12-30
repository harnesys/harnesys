// biome-ignore-all lint/style/noExcessiveLinesPerFile: thread message queue runtime
import type { Logger } from '@harnesys/brix';
import type { RunAcceptedResponse, RunEnvironment } from '@harnesys/contracts';
import {
  type RunLifecycleStore,
  type RunRecord,
  type SessionEvent,
  type SessionHandle,
  type SteerMessage,
} from 'harnesys';
import { triggerInstanceIdOfClientEventId } from '../../domain/addons/trigger-fire-key.ts';
import type { ThreadQueueDrainResult } from '../../domain/thread/local-executor.port.ts';
import { APPROVAL_WAKE_ORIGIN } from '../../domain/thread/local-executor.port.ts';
import { ThreadValidationException } from '../../domain/thread/thread.error.ts';
import { queuedMessageClientEventId } from '../../domain/thread/thread-message-queue-identity.ts';
import {
  clearThreadMessageDelivered,
  listQueuedThreadMessages,
  listUndeliveredQueueThreadIds,
  listUndeliveredRunMessages,
  listUndeliveredThreadMessages,
  markThreadMessageDelivered,
  type QueuedThreadMessage,
} from '../org-sqlite/thread-message-queue.store.ts';
import type { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { type AgentChangeParkSweep, agentChangeParkSweepOf } from './agent-change-park-sweep.ts';
import type { OrgRuntimeDeps, OrgStoreScope } from './org-runtime.types.ts';
import { busyResultOf, steeringTargetIsLive } from './org-runtime-queue-busy.ts';
import { environmentForOf } from './org-runtime-queue-environment.ts';
import { drainThreadQueueSoon, queueOpsOf, type RuntimeQueueOps } from './org-runtime-queue-ops.ts';
import type { SendThreadMessageInput } from './org-runtime-runs.ts';
import { sendThreadMessage } from './org-runtime-runs.ts';
import { isThreadBusyError } from './run-append-context.ts';

export interface ThreadQueueDrainerDeps {
  persistence: PersistenceProvider;
  orgId: string;
  lifecycle: Pick<RunLifecycleStore, 'activeByThread' | 'get'>;
  send: (input: SendThreadMessageInput) => Promise<RunAcceptedResponse>;
  environmentFor?: (threadId: string, agentId: string) => Promise<RunEnvironment | undefined>;
  onDelivered: (item: QueuedThreadMessage, runId: string) => void;
  canStartRun?: (threadId: string) => Promise<boolean>;
  preemptTimerWait?: (record: RunRecord) => Promise<boolean>;
  logger?: Logger;
}

export interface ThreadQueueRuntimeDeps {
  persistence: PersistenceProvider;
  orgId: string;
  lifecycle: RunLifecycleStore;
  sessionFor: (threadId: string, agentId: string) => Promise<SessionHandle>;
  requestedSkills: Map<string, string[]>;
  requestedModes: Map<string, string | undefined>;
  kick: () => void;
  environmentFor?: (threadId: string, agentId: string) => Promise<RunEnvironment | undefined>;
  onDelivered: (item: QueuedThreadMessage, runId: string) => void;
  canStartRun?: (threadId: string) => Promise<boolean>;
  preemptTimerWait?: (record: RunRecord) => Promise<boolean>;
  onDrainStart?: (threadId: string) => void;
  onDrainEnd?: (threadId: string) => void;
  logger?: Logger;
}

export function canStartRunOf(
  deps: OrgRuntimeDeps,
): ((threadId: string) => Promise<boolean>) | undefined {
  const gate = deps.issueThreadGate;
  return gate === undefined ? undefined : (threadId) => gate.canStartRun(deps.orgId, threadId);
}

export interface OrgRunControl {
  lifecycle: RunLifecycleStore;
  requestedSkills: Map<string, string[]>;
  requestedModes: Map<string, string | undefined>;
  sessionFor: (threadId: string, agentId: string) => Promise<SessionHandle>;
  kick: () => void;
}

export interface OrgRuntimeQueueWiring {
  drainMessageQueue: (threadId: string) => Promise<ThreadQueueDrainResult>;
  queueOps: RuntimeQueueOps;
  agentChangeParkSweep?: AgentChangeParkSweep;
}

export async function wireOrgQueue(input: {
  deps: OrgRuntimeDeps;
  storeScope: OrgStoreScope;
  runControl: OrgRunControl;
  preemptTimerWait?: (record: RunRecord) => Promise<boolean>;
  onDrainStart?: (threadId: string) => void;
  onDrainEnd?: (threadId: string) => void;
}): Promise<OrgRuntimeQueueWiring> {
  const { deps } = input;
  const environmentFor = environmentForOf(deps);
  const drainMessageQueue = createThreadQueueDrainer({
    persistence: deps.persistence,
    orgId: deps.orgId,
    ...input.runControl,
    ...(environmentFor === undefined ? {} : { environmentFor }),
    onDelivered: (item, runId) =>
      deps.triggerScripts.deliverDeferredPost(deps.orgId, item.itemId, runId),
    canStartRun: canStartRunOf(deps),
    ...(input.preemptTimerWait === undefined ? {} : { preemptTimerWait: input.preemptTimerWait }),
    ...(input.onDrainStart === undefined ? {} : { onDrainStart: input.onDrainStart }),
    ...(input.onDrainEnd === undefined ? {} : { onDrainEnd: input.onDrainEnd }),
    logger: deps.logger,
  });
  await sweepQueuedThreads(deps.persistence, deps.orgId, drainMessageQueue, input.runControl.kick);
  const publishThreadEvent =
    deps.threadEvents === undefined
      ? undefined
      : (threadId: string, event: SessionEvent): void => {
          deps.threadEvents?.emit(deps.orgId, { type: 'events', threadId, events: [event] });
        };
  const queueOps = queueOpsOf(
    input.storeScope,
    drainMessageQueue,
    input.runControl.kick,
    publishThreadEvent,
  );
  const agentChangeParkSweep =
    deps.approvals === undefined
      ? undefined
      : agentChangeParkSweepOf({
          orgId: deps.orgId,
          persistence: deps.persistence,
          lifecycle: input.runControl.lifecycle,
          enqueueMessage: (message) => queueOps.enqueueMessage(message),
          drainMessageQueue,
          ...(deps.logger === undefined ? {} : { logger: deps.logger }),
        });
  return {
    drainMessageQueue,
    queueOps,
    ...(agentChangeParkSweep === undefined ? {} : { agentChangeParkSweep }),
  };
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
    runtime.onDrainStart?.(threadId);
    const pending = drainThreadMessageQueue(
      {
        persistence: runtime.persistence,
        orgId: runtime.orgId,
        lifecycle: runtime.lifecycle,
        onDelivered: runtime.onDelivered,
        ...(runtime.environmentFor === undefined ? {} : { environmentFor: runtime.environmentFor }),
        ...(runtime.canStartRun === undefined ? {} : { canStartRun: runtime.canStartRun }),
        ...(runtime.preemptTimerWait === undefined
          ? {}
          : { preemptTimerWait: runtime.preemptTimerWait }),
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
    ).finally(() => {
      inflight.delete(threadId);
      runtime.onDrainEnd?.(threadId);
    });
    inflight.set(threadId, pending);
    return pending;
  };
}

export async function sweepQueuedThreads(
  persistence: PersistenceProvider,
  orgId: string,
  drain: (threadId: string) => Promise<ThreadQueueDrainResult>,
  kick: () => void,
): Promise<void> {
  for (const threadId of await listUndeliveredQueueThreadIds(persistence, orgId)) {
    drainThreadQueueSoon(drain, kick, threadId);
  }
}

export async function drainThreadMessageQueue(
  deps: ThreadQueueDrainerDeps,
  threadId: string,
): Promise<ThreadQueueDrainResult> {
  const queued = await listQueuedThreadMessages(deps.persistence, deps.orgId, threadId);
  for (const item of queued) {
    const result = await drainThreadMessage(deps, item, threadId);
    if (result !== null) {
      return result;
    }
  }
  return { status: 'empty' };
}

async function drainThreadMessage(
  deps: ThreadQueueDrainerDeps,
  item: QueuedThreadMessage,
  threadId: string,
): Promise<ThreadQueueDrainResult | null> {
  if (item.targetRunId !== null) {
    if (await steeringTargetIsLive(deps, item.targetRunId)) {
      return { status: 'busy' };
    }
    await markThreadMessageDelivered(
      deps.persistence,
      deps.orgId,
      item.itemId,
      new Date().toISOString(),
    );
    return null;
  }
  const active = await deps.lifecycle.activeByThread(threadId);
  if (active !== null) {
    return busyResultOf(deps, active);
  }
  if (!(await canDeliver(deps, item, threadId))) {
    return null;
  }
  const run = await deliverQueuedThreadMessage(deps, item);
  return run === null ? { status: 'busy' } : { status: 'delivered', runId: run };
}

async function canDeliver(
  deps: ThreadQueueDrainerDeps,
  item: QueuedThreadMessage,
  threadId: string,
): Promise<boolean> {
  if (deps.canStartRun === undefined || (await deps.canStartRun(threadId))) {
    return true;
  }
  await markThreadMessageDelivered(
    deps.persistence,
    deps.orgId,
    item.itemId,
    new Date().toISOString(),
  );
  deps.logger?.warn(
    { orgId: deps.orgId, threadId, itemId: item.itemId },
    'dropped queued message for a closed issue',
  );
  return false;
}

async function deliverQueuedThreadMessage(
  deps: ThreadQueueDrainerDeps,
  item: QueuedThreadMessage,
): Promise<string | null> {
  const agentId = item.targetAgentId;
  if (agentId === null) {
    await clearThreadMessageDelivered(deps.persistence, deps.orgId, item.itemId);
    throw new ThreadValidationException(`queued message has no target agent: ${item.itemId}`);
  }
  await markThreadMessageDelivered(
    deps.persistence,
    deps.orgId,
    item.itemId,
    new Date().toISOString(),
  );
  const environment = await deps.environmentFor?.(item.threadId, agentId);
  const triggerInstanceId = triggerInstanceIdOfClientEventId(item.clientEventId);
  let accepted: RunAcceptedResponse;
  try {
    accepted = await deps.send({
      threadId: item.threadId,
      agentId,
      text: item.text,
      ...(environment === undefined ? {} : { environment }),
      ...(item.attachments ? { attachments: item.attachments } : {}),
      ...(item.origin ? { origin: item.origin } : {}),
      clientEventId: queuedMessageClientEventId(item),
      ...(triggerInstanceId === undefined ? {} : { triggerInstanceId }),
      ...(item.mode ? { mode: item.mode } : {}),
      ...(item.quote ? { quote: item.quote } : {}),
      ...(item.mentionedActorIds.length > 0 ? { mentionedActorIds: item.mentionedActorIds } : {}),
      ...(item.threadSeq !== null ? { triggerThreadSeq: item.threadSeq } : {}),
    });
  } catch (error) {
    await clearThreadMessageDelivered(deps.persistence, deps.orgId, item.itemId);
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

export interface SteeringChannel {
  steer: (threadId: string) => Promise<SteerMessage[]>;
  steerRun: (threadId: string, runId: string) => Promise<SteerMessage[]>;
  ack: (itemIds: string[]) => Promise<void>;
}

export function createSteeringChannel(
  persistence: PersistenceProvider,
  orgId: string,
): SteeringChannel {
  return {
    steer: async (threadId) => {
      const items = await listUndeliveredThreadMessages(persistence, orgId, threadId);
      return items.filter((item) => item.origin !== APPROVAL_WAKE_ORIGIN).map(steerMessageOf);
    },
    steerRun: async (threadId, runId) => {
      const items = await listUndeliveredRunMessages(persistence, orgId, threadId, runId);
      return items.map(steerMessageOf);
    },
    ack: async (itemIds) => {
      const now = new Date().toISOString();
      for (const itemId of itemIds) {
        await markThreadMessageDelivered(persistence, orgId, itemId, now);
      }
    },
  };
}

function steerMessageOf(item: QueuedThreadMessage): SteerMessage {
  return {
    itemId: item.itemId,
    text: item.text,
    ...(item.attachments && item.attachments.length > 0 ? { attachments: item.attachments } : {}),
    ...(item.quote ? { quote: item.quote } : {}),
    ...(item.mentionedActorIds.length > 0 ? { mentionedActorIds: item.mentionedActorIds } : {}),
    ...(item.origin ? { origin: item.origin } : {}),
    clientEventId: queuedMessageClientEventId(item),
  };
}

export { drainThreadQueueSoon } from './org-runtime-queue-ops.ts';
