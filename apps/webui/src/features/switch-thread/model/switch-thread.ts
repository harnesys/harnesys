import { isMemoryUsagePurpose } from '@harnesys/contracts';
import type { SessionEvent } from '@harnesys/studio-shared';
import { useAgentStore } from '@/entities/agent';
import { useSessionStore } from '@/entities/session';
import {
  clearActiveThreadId,
  latestThread,
  setActiveThreadId,
  type Thread,
  toClientThread,
  useThreadStore,
} from '@/entities/thread';
import { createDirectThread, createThreadRecord, deleteThreadRecord } from '@/shared/api';
export function threadById(threads: Thread[], threadId: string): Thread | null {
  return threads.find((thread) => thread.id === threadId) ?? null;
}
export async function closeThread(
  threadId: string,
  knownThread?: Thread | null,
): Promise<string | null> {
  const thread = useThreadStore.getState().byId(threadId) ?? knownThread ?? null;
  if (!thread) {
    return null;
  }
  await deleteThreadRecord(threadId);
  useSessionStore.getState().removeForThreads([threadId]);
  useThreadStore.getState().remove(threadId);
  const remaining = useThreadStore.getState().items;
  const sameKind = latestThread(remaining.filter((item) => item.kind === thread.kind))?.id ?? null;
  const next =
    thread.agentId && thread.kind !== 'group'
      ? (useThreadStore.getState().latestForAgent(thread.agentId)?.id ?? sameKind)
      : sameKind;
  if (next) {
    setActiveThreadId(thread.agentId, next);
  } else {
    clearActiveThreadId(thread.agentId);
  }
  return next;
}
export async function openNewThread(
  agentId: string | null,
  _orgId: string,
): Promise<string | null> {
  if (!agentId) {
    return null;
  }
  const agent = useAgentStore.getState().byId(agentId);
  if (!agent) {
    return null;
  }
  const record = await createThreadRecord({
    agentId: agent.id,
  });
  useThreadStore.getState().upsert(toClientThread(record));
  useSessionStore.getState().replaceEvents(record.id, record.events);
  setActiveThreadId(agentId, record.id);
  return record.id;
}
function rememberRecord(record: Parameters<typeof toClientThread>[0]): Thread {
  const thread = toClientThread(record);
  useThreadStore.getState().upsert(thread);
  return thread;
}
export async function openActorChat(actorId: string): Promise<Thread | null> {
  const record = await createDirectThread(actorId);
  const thread = rememberRecord(record);
  setActiveThreadId(thread.agentId, thread.id);
  return thread;
}
export interface OpenGroupThreadInput {
  memberActorIds: string[];
  title?: string;
  icon?: string;
  color?: string;
}
export async function openGroupThread(input: OpenGroupThreadInput): Promise<string | null> {
  const record = await createThreadRecord({
    memberActorIds: input.memberActorIds,
    kind: 'group',
    ...(input.title ? { title: input.title } : {}),
    ...(input.icon ? { icon: input.icon } : {}),
    ...(input.color ? { color: input.color } : {}),
  });
  const thread = rememberRecord(record);
  setActiveThreadId(thread.agentId, thread.id);
  return thread.id;
}
export async function branchThread(
  forkAt: string,
  agentId: string,
  currentThreadId: string,
  _orgId: string,
): Promise<string | null> {
  const parent = useThreadStore.getState().byId(currentThreadId);
  if (!parent) {
    return null;
  }
  const agent = useAgentStore.getState().byId(agentId);
  if (!agent) {
    return null;
  }
  const events = useSessionStore.getState().eventsOf(currentThreadId);
  const record = await createThreadRecord({
    agentId: agent.id,
    title: branchTitle(titleSource(events, forkAt)),
    parentThreadId: currentThreadId,
    forkAt,
  });
  const thread = rememberRecord(record);
  setActiveThreadId(agent.id, thread.id);
  return thread.id;
}
function titleSource(events: SessionEvent[], forkAt: string): string {
  for (const event of events) {
    if ('id' in event && event.id === forkAt && 'text' in event && typeof event.text === 'string') {
      return event.text;
    }
  }
  const fromRun = events
    .filter(
      (event) =>
        event.runId === forkAt &&
        (event.type === 'text-delta' ||
          (event.type === 'model.usage' && !isMemoryUsagePurpose(event.purpose))),
    )
    .map((event) => ('text' in event ? event.text : ''))
    .join('');
  return fromRun;
}
function branchTitle(content: string): string {
  const compact = content.trim().replace(/\s+/g, ' ');
  if (compact.length <= 28) {
    return compact || 'Branch';
  }
  return `${compact.slice(0, 28).trimEnd()}…`;
}
