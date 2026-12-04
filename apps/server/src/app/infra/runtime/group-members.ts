import { loadThreadRoster } from '../../application/threads/thread-roster.helpers.ts';
import type { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { GroupChannelMember } from '../../domain/thread/prepare-runtime-input.ts';
import { mentionSlug } from '../../domain/thread/responder-policy.ts';
import type { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import type { ThreadParticipantRepositoryPort } from '../../domain/thread/thread-participant-repository.port.ts';
import type { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { rosterEntries } from '../../domain/thread/thread-roster.ts';

export interface GroupMembersDeps {
  orgId: string;
  threads: ThreadRepositoryPort;
  threadMembers: ThreadMemberRepositoryPort;
  actors: ActorDirectoryPort;
  participants: ThreadParticipantRepositoryPort;
}

export async function groupMembersOf(
  deps: GroupMembersDeps,
  threadId: string,
  selfAgentId: string,
): Promise<GroupChannelMember[] | undefined> {
  const thread = await deps.threads.findById(deps.orgId, threadId);
  if (thread?.kind !== 'group') {
    return undefined;
  }
  const members: GroupChannelMember[] = [];
  const seen = new Set<string>();
  const add = (name: string, isSelf: boolean, handleSource = name): void => {
    const handle = mentionSlug(handleSource);
    if (!handle || seen.has(handle)) {
      return;
    }
    seen.add(handle);
    members.push({ name, handle, isSelf });
  };
  const roster = await loadThreadRoster(
    { members: deps.threadMembers, actors: deps.actors },
    deps.orgId,
    threadId,
  );
  for (const { actor } of rosterEntries(roster)) {
    add(
      actor.displayName,
      actor.kind === 'agent' && actor.refId === selfAgentId,
      actor.handle ?? actor.displayName,
    );
  }
  for (const participant of await deps.participants.listByThread(deps.orgId, threadId)) {
    add(participant.displayName, false, participant.username ?? participant.displayName);
  }
  return members;
}
