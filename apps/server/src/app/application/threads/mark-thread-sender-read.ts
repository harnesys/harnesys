import type { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { ThreadReadStateRepositoryPort } from '../../domain/thread/thread-read-state-repository.port.ts';

export async function markThreadSenderRead(deps: {
  orgId: string;
  threadId: string;
  userId: string | undefined;
  actors: ActorDirectoryPort;
  readStates: ThreadReadStateRepositoryPort;
}): Promise<void> {
  if (deps.userId === undefined) {
    return;
  }
  const actor = await deps.actors.findByRef(deps.orgId, 'user', deps.userId);
  if (actor === null) {
    return;
  }
  await deps.readStates.markRead(deps.orgId, deps.threadId, actor.id, new Date().toISOString());
}
