import type { ActorRecord, ActorStatus } from '../actor/actor.ts';
import type { ThreadMemberRecord } from './thread.ts';

export interface ThreadRosterEntry {
  member: ThreadMemberRecord;
  actor: ActorRecord;
}

export interface ThreadAgentMember {
  actorId: string;
  agentId: string;
  name: string;
  status: ActorStatus;
}

export interface ThreadPersonMember {
  actorId: string;
  userId: string;
  name: string;
  handle: string | null;
  status: ActorStatus;
}

export interface ThreadRoster {
  members: ThreadMemberRecord[];
  actorsById: ReadonlyMap<string, ActorRecord>;
}

export function rosterOf(
  members: readonly ThreadMemberRecord[],
  actors: readonly ActorRecord[],
): ThreadRoster {
  return {
    members: [...members],
    actorsById: new Map(actors.map((actor) => [actor.id, actor] as const)),
  };
}

export function rosterEntries(roster: ThreadRoster): ThreadRosterEntry[] {
  return roster.members.flatMap((member) => {
    const actor = roster.actorsById.get(member.actorId);
    return actor === undefined ? [] : [{ member, actor }];
  });
}

export function agentMembersOf(roster: ThreadRoster): ThreadAgentMember[] {
  return rosterEntries(roster).flatMap(({ actor }) =>
    actor.kind === 'agent'
      ? [
          {
            actorId: actor.id,
            agentId: actor.refId,
            name: actor.displayName,
            status: actor.status,
          },
        ]
      : [],
  );
}

export function personMembersOf(roster: ThreadRoster): ThreadPersonMember[] {
  return rosterEntries(roster).flatMap(({ actor }) =>
    actor.kind === 'user'
      ? [
          {
            actorId: actor.id,
            userId: actor.refId,
            name: actor.displayName,
            handle: actor.handle,
            status: actor.status,
          },
        ]
      : [],
  );
}

export function agentMemberOf(
  roster: ThreadRoster,
  actorId: string,
): ThreadAgentMember | undefined {
  return agentMembersOf(roster).find((member) => member.actorId === actorId);
}

export function activeAgentMembersOf(roster: ThreadRoster): ThreadAgentMember[] {
  return agentMembersOf(roster).filter((member) => member.status === 'active');
}
