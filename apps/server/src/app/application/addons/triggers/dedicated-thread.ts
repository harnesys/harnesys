import type { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import { ThreadMemberRepositoryPort } from '../../../domain/thread/thread-member-repository.port.ts';
import { NO_FORK, ThreadCreationService } from '../../threads/thread-creation.service.ts';
import type { TriggerTargetUnion } from './trigger-target.schema.ts';

export interface DedicatedThreadDeps {
  createThread: ThreadCreationService;
  threadMembers: ThreadMemberRepositoryPort;
  actors: ActorDirectoryPort;
}

export interface DedicatedTargetDeps extends DedicatedThreadDeps {
  assertTarget: (target: unknown, exceptInstanceId?: string) => Promise<TriggerTargetUnion>;
}

export interface DedicatedTargetRequest {
  orgId: string;
  target: unknown;
  label: string;
  originThreadId?: string;
  exceptInstanceId?: string;
  icon?: string;
  color?: string;
}

export interface DedicatedThreadRequest {
  orgId: string;
  label: string;
  originThreadId?: string;
  icon?: string;
  color?: string;
}

interface DedicatedAgentTarget {
  target: Record<string, unknown>;
  agentId: string;
}

export function dedicatedAgentTargetOf(target: unknown): DedicatedAgentTarget | undefined {
  if (typeof target !== 'object' || target === null || Array.isArray(target)) {
    return undefined;
  }
  const record = target as Record<string, unknown>;
  if ((record.kind !== undefined && record.kind !== 'thread') || record.threadId !== undefined) {
    return undefined;
  }
  return typeof record.agentId === 'string'
    ? { target: record, agentId: record.agentId }
    : undefined;
}

export async function resolveTargetWithDedicatedThread(
  deps: DedicatedTargetDeps,
  request: DedicatedTargetRequest,
): Promise<TriggerTargetUnion> {
  const dedicated = dedicatedAgentTargetOf(request.target);
  if (dedicated === undefined) {
    return await deps.assertTarget(request.target, request.exceptInstanceId);
  }
  const threadId = await createDedicatedThread(
    deps,
    {
      orgId: request.orgId,
      label: request.label,
      ...(request.originThreadId === undefined ? {} : { originThreadId: request.originThreadId }),
      ...(request.icon === undefined ? {} : { icon: request.icon }),
      ...(request.color === undefined ? {} : { color: request.color }),
    },
    dedicated.agentId,
  );
  return await deps.assertTarget({ ...dedicated.target, threadId }, request.exceptInstanceId);
}

export async function createDedicatedThread(
  deps: DedicatedThreadDeps,
  request: DedicatedThreadRequest,
  agentId: string,
): Promise<string> {
  const creator = await threadOwnerActorOf(deps, request.orgId, request.originThreadId);
  const thread = await deps.createThread.execute(
    {
      orgId: request.orgId,
      ...(creator === undefined ? {} : { actorId: creator }),
      body: {
        agentId,
        kind: 'chat',
        title: request.label,
        origin: 'automation',
        ...(request.icon === undefined ? {} : { icon: request.icon }),
        ...(request.color === undefined ? {} : { color: request.color }),
        policy: { historyMode: 'none' },
      },
    },
    NO_FORK,
  );
  return thread.id;
}

async function threadOwnerActorOf(
  deps: DedicatedThreadDeps,
  orgId: string,
  threadId?: string,
): Promise<string | undefined> {
  if (threadId === undefined) {
    return undefined;
  }
  const members = await deps.threadMembers.listByThread(orgId, threadId);
  const fallback: string[] = [];
  for (const member of members) {
    const actor = await deps.actors.findById(orgId, member.actorId);
    if (actor === null || actor.kind !== 'user' || actor.status !== 'active') {
      continue;
    }
    if (member.role === 'owner') {
      return actor.id;
    }
    fallback.push(actor.id);
  }
  return fallback[0];
}
