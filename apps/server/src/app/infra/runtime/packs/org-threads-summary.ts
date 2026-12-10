import type { ThreadSummary } from 'harnesys';
import { loadThreadRosters } from '../../../application/threads/thread-roster.helpers.ts';
import type { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import type { ThreadRecord } from '../../../domain/thread/thread.ts';
import type { ThreadMemberRepositoryPort } from '../../../domain/thread/thread-member-repository.port.ts';
import type { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import { agentMembersOf, personMembersOf } from '../../../domain/thread/thread-roster.ts';

export interface ThreadSummaryDeps {
  threads: ThreadRepositoryPort;
  threadMembers: ThreadMemberRepositoryPort;
  actors: ActorDirectoryPort;
}

export async function summariesOf(
  deps: ThreadSummaryDeps,
  orgId: string,
  rows: readonly ThreadRecord[],
): Promise<ThreadSummary[]> {
  const rosters = await loadThreadRosters(
    { members: deps.threadMembers, actors: deps.actors },
    orgId,
    rows.map((row) => row.id),
  );
  return rows.map((row) => {
    const roster = rosters.get(row.id);
    const agents = roster === undefined ? [] : agentMembersOf(roster);
    const people = roster === undefined ? [] : personMembersOf(roster);
    const first = agents.at(0);
    return {
      id: row.id,
      title: row.title,
      kind: row.kind,
      agentId: first?.agentId ?? null,
      agentName: first?.name ?? null,
      members: [
        ...agents.map((member) => ({
          actorId: member.actorId,
          kind: 'agent' as const,
          displayName: member.name,
          handle: null,
          agentId: member.agentId,
          role: (roster?.members.find((row) => row.actorId === member.actorId)?.role ?? 'member') as
            | 'owner'
            | 'member',
        })),
        ...people.map((member) => ({
          actorId: member.actorId,
          kind: 'user' as const,
          displayName: member.name,
          handle: member.handle,
          agentId: null,
          role: (roster?.members.find((row) => row.actorId === member.actorId)?.role ?? 'member') as
            | 'owner'
            | 'member',
        })),
      ],
    };
  });
}

export async function requireSummary(
  deps: ThreadSummaryDeps,
  orgId: string,
  threadId: string,
): Promise<ThreadSummary> {
  const thread = await deps.threads.findById(orgId, threadId);
  if (thread === undefined) {
    throw new Error(`thread not found: ${threadId}`);
  }
  const [summary] = await summariesOf(deps, orgId, [thread]);
  if (summary === undefined) {
    throw new Error(`thread not found: ${threadId}`);
  }
  return summary;
}
