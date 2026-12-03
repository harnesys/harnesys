import type { CreateThreadBody, ThreadKind, ThreadVisibility } from '@harnesys/contracts';
import { ActorDeparted, ActorNotFound } from '../../domain/actor/actor.error.ts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import {
  ThreadMemberInvalid,
  ThreadValidationException,
} from '../../domain/thread/thread.error.ts';

export interface ResolvedCreate {
  kind: ThreadKind;
  visibility: ThreadVisibility;
  agent: AgentRecord | null;
  agentActor: ActorRecord | null;
  members: ActorRecord[];
  creator: ActorRecord | null;
  issueId: string | null;
}

export function defaultKind(body: CreateThreadBody): ThreadKind {
  if (body.issueId) {
    return 'issue';
  }
  if ((body.memberActorIds?.length ?? 0) > 0) {
    return 'group';
  }
  return 'chat';
}

export function defaultVisibility(kind: ThreadKind): ThreadVisibility {
  return kind === 'chat' || kind === 'direct' ? 'members' : 'org';
}

export async function resolveMemberActors(
  actors: ActorDirectoryPort,
  orgId: string,
  actorIds: readonly string[],
): Promise<ActorRecord[]> {
  const out: ActorRecord[] = [];
  for (const actorId of [...new Set(actorIds)]) {
    const actor = await actors.findById(orgId, actorId);
    if (actor === null) {
      throw new ActorNotFound(actorId);
    }
    if (actor.status === 'departed') {
      throw new ActorDeparted(actorId);
    }
    out.push(actor);
  }
  return out;
}

export function validateThreadKind(input: {
  kind: ThreadKind;
  agent: AgentRecord | null;
  agentActor: ActorRecord | null;
  issueId: string | null;
  creator: ActorRecord | null;
  memberActors: ActorRecord[];
}): ThreadKind {
  const { kind, issueId } = input;
  if (kind === 'issue' && issueId === null) {
    throw new ThreadValidationException('issue threads require issueId');
  }
  if (kind !== 'issue' && issueId !== null) {
    throw new ThreadValidationException('issueId requires kind "issue"');
  }
  if ((kind === 'schedule' || kind === 'webhook') && input.agent === null) {
    throw new ThreadValidationException(`a ${kind} thread requires agentId`);
  }
  if (kind === 'chat') {
    validateChat(input);
  }
  if (kind === 'group') {
    validateGroup(input.creator, input.agentActor, input.memberActors);
  }
  return kind;
}

function validateChat(input: {
  creator: ActorRecord | null;
  memberActors: ActorRecord[];
  agent: AgentRecord | null;
  agentActor: ActorRecord | null;
}): void {
  const { creator, memberActors, agent, agentActor } = input;
  const users = [creator, ...memberActors].filter(
    (actor): actor is ActorRecord => actor !== null && actor.kind === 'user',
  );
  if (users.length > 1) {
    throw new ThreadValidationException(
      'a chat thread has one person and one agent; use a group thread for more people',
    );
  }
  if (memberActors.some((actor) => actor.kind === 'agent')) {
    throw new ThreadValidationException(
      'a chat thread has exactly one agent; pass agentId or create a group thread',
    );
  }
  if (agent === null || agentActor === null) {
    throw new ThreadMemberInvalid(
      'a chat thread requires an active agent; pass agentId of an active agent (create one in Agents first)',
      { kind: 'chat', agentId: null },
    );
  }
  if (agent.status !== 'active' || agentActor.status !== 'active') {
    throw new ThreadMemberInvalid(
      `agent ${agent.name} is not active; activate it or choose another active agent for this chat`,
      { kind: 'chat', agentId: agent.id, status: agent.status, actorStatus: agentActor.status },
    );
  }
}

function validateGroup(
  creator: ActorRecord | null,
  agentActor: ActorRecord | null,
  memberActors: ActorRecord[],
): void {
  const total = new Set(
    [creator?.id ?? null, agentActor?.id ?? null, ...memberActors.map((actor) => actor.id)].filter(
      (value): value is string => value !== null,
    ),
  );
  if (total.size < 2) {
    throw new ThreadValidationException('a group thread needs at least two actors');
  }
}
