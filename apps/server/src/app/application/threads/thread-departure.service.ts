import { Injectable } from '@harnesys/brix';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { ThreadAudienceResolver } from './thread-audience.resolver.ts';
import { ThreadBroadcastNotifier } from './thread-broadcast.notifier.ts';

export interface ThreadDepartureResult {
  actorId: string;
  threadIds: string[];
  promotedThreadIds: string[];
}

@Injectable()
export class ThreadDepartureService {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly members: ThreadMemberRepositoryPort,
    private readonly actors: ActorDirectoryPort,
    private readonly audience: ThreadAudienceResolver,
    private readonly notifier: ThreadBroadcastNotifier,
  ) {}

  async departActor(orgId: string, actorId: string): Promise<ThreadDepartureResult> {
    const threadIds = await this.members.listThreadIdsByActor(orgId, actorId);
    const promotedThreadIds: string[] = [];
    const removedThreadIds: string[] = [];
    for (const threadId of threadIds) {
      const thread = await this.threads.findById(orgId, threadId);
      if (thread === undefined || !departureCleansMembership(thread.kind)) {
        continue;
      }
      const removed = await this.members.find(orgId, threadId, actorId);
      if (removed === undefined) {
        continue;
      }
      await this.members.remove(orgId, threadId, actorId);
      removedThreadIds.push(threadId);
      this.audience.invalidate(orgId, threadId);
      const remaining = await this.members.listByThread(orgId, threadId);
      if (remaining.some((member) => member.role === 'owner')) {
        await this.publishCurrent(orgId, threadId);
        continue;
      }
      const activeIds = new Set(
        (await this.actors.listAll(orgId))
          .filter((actor) => actor.status === 'active')
          .map((actor) => actor.id),
      );
      const candidate = [...remaining]
        .filter((member) => activeIds.has(member.actorId))
        .sort(
          (left, right) =>
            left.joinedAt.localeCompare(right.joinedAt) ||
            left.actorId.localeCompare(right.actorId),
        )[0];
      if (candidate !== undefined) {
        await this.members.setRole(orgId, threadId, candidate.actorId, 'owner');
        promotedThreadIds.push(threadId);
      }
      await this.publishCurrent(orgId, threadId);
    }
    return { actorId, threadIds: removedThreadIds, promotedThreadIds };
  }

  async publishCurrent(orgId: string, threadId: string): Promise<void> {
    const current = await this.threads.findById(orgId, threadId);
    if (current !== undefined) {
      await this.notifier.publishThread(orgId, current);
    }
  }
}

function departureCleansMembership(kind: string): boolean {
  return kind === 'chat' || kind === 'group';
}
