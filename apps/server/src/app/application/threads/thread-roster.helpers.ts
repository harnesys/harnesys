import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { ThreadMemberRecord } from '../../domain/thread/thread.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { rosterOf, type ThreadRoster } from '../../domain/thread/thread-roster.ts';

export interface ThreadRosterDeps {
  members: ThreadMemberRepositoryPort;
  actors: ActorDirectoryPort;
}

export async function loadThreadRoster(
  deps: ThreadRosterDeps,
  orgId: string,
  threadId: string,
): Promise<ThreadRoster> {
  const [members, actors] = await Promise.all([
    deps.members.listByThread(orgId, threadId),
    deps.actors.listAll(orgId),
  ]);
  return rosterOf(members, actors);
}

export async function loadThreadRosters(
  deps: ThreadRosterDeps,
  orgId: string,
  threadIds: readonly string[],
): Promise<Map<string, ThreadRoster>> {
  const [members, actors] = await Promise.all([
    deps.members.listByThreads(orgId, [...threadIds]),
    deps.actors.listAll(orgId),
  ]);
  const membersByThread = new Map<string, ThreadMemberRecord[]>();
  for (const member of members) {
    const list = membersByThread.get(member.threadId) ?? [];
    list.push(member);
    membersByThread.set(member.threadId, list);
  }
  return new Map(
    threadIds.map((threadId) => [threadId, rosterOf(membersByThread.get(threadId) ?? [], actors)]),
  );
}
