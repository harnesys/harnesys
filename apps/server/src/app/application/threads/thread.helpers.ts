import type {
  RunLifecycleStatus,
  ThreadActiveRun,
  ThreadMemberPublic,
  ThreadParticipant,
  ThreadPublic,
  ThreadSummary,
} from '@harnesys/contracts';
import type { RunAttribution, RunVia } from 'harnesys';
import { toActorRef } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type {
  ThreadActiveRun as StoredActiveRun,
  ThreadInsert,
  ThreadParticipantRecord,
  ThreadReadStateRecord,
  ThreadRecord,
} from '../../domain/thread/thread.ts';
import { isThreadUnreadForActor } from '../../domain/thread/thread.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { ThreadParticipantRepositoryPort } from '../../domain/thread/thread-participant-repository.port.ts';
import { ThreadReadStateRepositoryPort } from '../../domain/thread/thread-read-state-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { projectThreadEvents } from './thread-events-projection.ts';
import { evalBenchIdOf, evalBenchTitleOf, originOf, workflowRunIdOf } from './thread-origin.ts';

export const DEFAULT_THREAD_TITLE = 'New chat';

export interface ThreadSummaryDeps {
  members: ThreadMemberRepositoryPort;
  readStates: ThreadReadStateRepositoryPort;
  participants: ThreadParticipantRepositoryPort;
  actors: ActorDirectoryPort;
}

export async function insertAgentThread(
  deps: {
    threads: ThreadRepositoryPort;
    members: ThreadMemberRepositoryPort;
    actors: ActorDirectoryPort;
  },
  rec: ThreadInsert,
  agentId: string,
): Promise<ThreadRecord> {
  const thread = await deps.threads.insert(rec);
  const actor = await deps.actors.findByRef(rec.orgId, 'agent', agentId);
  if (actor === null) {
    throw new Error(
      `agent ${agentId} has no actor in org ${rec.orgId}; cannot create its thread membership`,
    );
  }
  await deps.members.ensure({
    orgId: rec.orgId,
    threadId: thread.id,
    actorId: actor.id,
    role: 'member',
    joinedAt: rec.createdAt,
  });
  return thread;
}

export async function membersOf(
  deps: ThreadSummaryDeps,
  orgId: string,
  threadId: string,
): Promise<ThreadMemberPublic[]> {
  return (await membersByThread(deps, orgId, [threadId])).get(threadId) ?? [];
}

export async function membersByThread(
  deps: ThreadSummaryDeps,
  orgId: string,
  threadIds: string[],
): Promise<Map<string, ThreadMemberPublic[]>> {
  const out = new Map<string, ThreadMemberPublic[]>();
  if (threadIds.length === 0) {
    return out;
  }
  const [rows, readStates, actors] = await Promise.all([
    deps.members.listByThreads(orgId, threadIds),
    deps.readStates.listByThreads(orgId, threadIds),
    deps.actors.listAll(orgId),
  ]);
  const actorById = new Map(actors.map((actor) => [actor.id, actor] as const));
  const mutedByActor = new Map(
    readStates.map((row) => [`${row.threadId}:${row.actorId}`, row.mutedAt] as const),
  );
  for (const row of rows) {
    const actor = actorById.get(row.actorId);
    if (actor === undefined) {
      continue;
    }
    const list = out.get(row.threadId) ?? [];
    list.push({
      actor: toActorRef(actor),
      agentId: actor.kind === 'agent' ? actor.refId : null,
      role: row.role,
      joinedAt: row.joinedAt,
      mutedAt: mutedByActor.get(`${row.threadId}:${row.actorId}`) ?? null,
    });
    out.set(row.threadId, list);
  }
  return out;
}

export async function participantsOf(
  deps: ThreadSummaryDeps,
  orgId: string,
  threadId: string,
): Promise<ThreadParticipant[]> {
  return (await deps.participants.listByThread(orgId, threadId)).map(toParticipant);
}

export async function participantsByThread(
  deps: ThreadSummaryDeps,
  orgId: string,
  threadIds: string[],
): Promise<Map<string, ThreadParticipant[]>> {
  const out = new Map<string, ThreadParticipant[]>();
  for (const row of await deps.participants.listByThreads(orgId, threadIds)) {
    const list = out.get(row.threadId) ?? [];
    list.push(toParticipant(row));
    out.set(row.threadId, list);
  }
  return out;
}

export function toParticipant(record: ThreadParticipantRecord): ThreadParticipant {
  return {
    id: record.id,
    provider: record.provider,
    providerUserId: record.providerUserId,
    displayName: record.displayName,
    username: record.username,
    role: record.role,
    lastSeenAt: record.lastSeenAt,
  };
}

export function unreadOf(input: {
  thread: ThreadRecord;
  readState: ThreadReadStateRecord | undefined;
  actorCreatedAt: string | null;
}): boolean {
  return isThreadUnreadForActor({
    threadUpdatedAt: input.thread.updatedAt,
    threadCreatedAt: input.thread.createdAt,
    actorCreatedAt: input.actorCreatedAt,
    lastSeenAt: input.readState?.lastSeenAt ?? null,
    mutedAt: input.readState?.mutedAt ?? null,
  });
}

export interface RunAttributionNames {
  userNameOf: (userId: string) => string | undefined;
  nodeNameOf: (nodeId: string) => string | undefined;
}

export type ActiveRunSource =
  | StoredActiveRun
  | {
      runId: string;
      status: string;
      leaseExpiresAt?: number;
      attribution?: RunAttribution;
    };

export function attributionOf(active: ActiveRunSource): {
  startedByUserId?: string;
  via?: RunVia;
  onNodeId?: string | null;
} {
  const record = active as { attribution?: RunAttribution };
  if (record.attribution) {
    return {
      startedByUserId: record.attribution.startedByUserId,
      via: record.attribution.via,
      onNodeId: record.attribution.onNodeId ?? null,
    };
  }
  const stored = active as StoredActiveRun;
  return {
    startedByUserId: stored.startedByUserId,
    via: stored.via,
    onNodeId: stored.onNodeId ?? null,
  };
}

export function activeRunOf(
  active: ActiveRunSource | null,
  waitingForProfileId?: string,
  names?: RunAttributionNames,
): ThreadActiveRun | null {
  if (!active) {
    return null;
  }
  const leaseExpired =
    active.status === 'running' &&
    active.leaseExpiresAt !== undefined &&
    active.leaseExpiresAt < Date.now();
  const attribution = attributionOf(active);
  const onNodeId = attribution.onNodeId;
  return {
    runId: active.runId,
    status: active.status as RunLifecycleStatus,
    leaseExpired: leaseExpired || undefined,
    waitingForProfileId:
      active.status === 'waiting' && waitingForProfileId ? waitingForProfileId : undefined,
    startedByUserId: attribution.startedByUserId,
    startedByName:
      attribution.startedByUserId && names
        ? names.userNameOf(attribution.startedByUserId)
        : undefined,
    via: attribution.via,
    onNodeId,
    onNodeName:
      onNodeId !== null && onNodeId !== undefined && names ? names.nodeNameOf(onNodeId) : undefined,
  };
}

export function pinnedOf(thread: ThreadRecord): boolean {
  return thread.metadata.pinned === true;
}

export function runModeOf(thread: ThreadRecord): string | undefined {
  const mode = thread.metadata.runMode;
  return typeof mode === 'string' ? mode : undefined;
}

export function iconOf(thread: ThreadRecord): string | null {
  const icon = thread.metadata.icon;
  return typeof icon === 'string' ? icon : null;
}

export function colorOf(thread: ThreadRecord): string | null {
  const color = thread.metadata.color;
  return typeof color === 'string' ? color : null;
}

export function lastErrorOf(
  thread: ThreadRecord,
): { runId: string; message: string; at: string } | null {
  const lastError = thread.metadata.lastError;
  if (typeof lastError !== 'object' || lastError === null) {
    return null;
  }
  const record = lastError as Record<string, unknown>;
  const runId = record.runId;
  const message = record.message;
  const at = record.at;
  if (typeof runId !== 'string' || typeof message !== 'string' || typeof at !== 'string') {
    return null;
  }
  return { runId, message, at };
}

export interface ThreadSummaryInput {
  thread: ThreadRecord;
  members: ThreadMemberPublic[];
  participants: ThreadParticipant[];
  active: ActiveRunSource | null;
  unread: boolean;
  lastSeenAt?: string | null;
  mutedAt?: string | null;
  waitingForProfileId?: string;
  names?: RunAttributionNames;
  bindingLocked?: boolean;
}

export function agentActorRefIdOf(member: ThreadMemberPublic): string | undefined {
  return member.agentId ?? undefined;
}

export function primaryAgentIdOfIds(
  thread: ThreadRecord,
  agentIds: readonly string[],
): string | undefined {
  const autoReply = thread.autoReplyAgentId;
  if (autoReply !== null && agentIds.includes(autoReply)) {
    return autoReply;
  }
  return agentIds[0];
}

export function primaryAgentIdOf(
  thread: ThreadRecord,
  members: ThreadMemberPublic[],
): string | null {
  const autoReply = thread.autoReplyAgentId;
  if (autoReply !== null && members.some((member) => agentActorRefIdOf(member) === autoReply)) {
    return autoReply;
  }
  return members.map(agentActorRefIdOf).find((agentId) => agentId !== undefined) ?? null;
}

export function toThreadSummary(input: ThreadSummaryInput): ThreadSummary {
  const { thread, members, participants, active, bindingLocked, names, waitingForProfileId } =
    input;
  const evalBenchId = evalBenchIdOf(thread);
  const evalBenchTitle = evalBenchTitleOf(thread);
  const workflowRunId = workflowRunIdOf(thread);
  return {
    id: thread.id,
    orgId: thread.orgId,
    title: thread.title,
    agentId: primaryAgentIdOf(thread, members),
    members,
    autoReplyAgentId: thread.autoReplyAgentId,
    policy: thread.policy,
    participants,
    kind: thread.kind,
    origin: originOf(thread),
    ...(evalBenchId === undefined ? {} : { evalBenchId }),
    ...(evalBenchTitle === undefined ? {} : { evalBenchTitle }),
    ...(workflowRunId === undefined ? {} : { workflowRunId }),
    visibility: thread.visibility,
    issueId: thread.issueId ?? null,
    parentThreadId: thread.parentThreadId,
    forkAt: thread.forkAt,
    createdAt: thread.createdAt,
    updatedAt: thread.updatedAt,
    lastSeenAt: input.lastSeenAt ?? null,
    mutedAt: input.mutedAt ?? null,
    unread: input.unread,
    pinned: pinnedOf(thread),
    archivedAt: thread.archivedAt ?? null,
    icon: iconOf(thread),
    color: colorOf(thread),
    runMode: runModeOf(thread),
    runProfileId: thread.runProfileId ?? null,
    workspaceRef: thread.workspaceRef ?? null,
    bindingLocked: bindingLocked ?? false,
    activeRun: activeRunOf(active, waitingForProfileId, names),
    lastError: lastErrorOf(thread),
  };
}

export function toThreadPublic(
  input: ThreadSummaryInput & { events: unknown[]; inheritedEventCount?: number },
): ThreadPublic {
  return {
    ...toThreadSummary(input),
    events: projectThreadEvents(input.events),
    inheritedEventCount: input.inheritedEventCount ?? 0,
  };
}
