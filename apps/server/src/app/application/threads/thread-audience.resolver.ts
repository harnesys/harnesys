import { Inject, Injectable, Logger } from '@harnesys/brix';
import {
  type EventsWatchAudience,
  ORG_AUDIENCE,
} from '../../domain/events-watch/events-watch-audience.ts';
import { SUBAGENT_THREAD_KIND, WORKFLOW_THREAD_KIND } from '../../domain/thread/thread.ts';
import { effectiveThreadVisibility } from '../../domain/thread/thread-access.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';

const MAX_CACHE_ENTRIES = 5_000;

@Injectable()
export class ThreadAudienceResolver {
  private readonly cache = new Map<string, EventsWatchAudience | null>();
  private readonly logger: Logger;

  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly members: ThreadMemberRepositoryPort,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('thread-audience');
  }

  async resolve(orgId: string, threadId: string): Promise<EventsWatchAudience | null> {
    return await this.resolveWithParents(orgId, threadId, new Set());
  }

  private async resolveWithParents(
    orgId: string,
    threadId: string,
    seen: Set<string>,
  ): Promise<EventsWatchAudience | null> {
    const key = `${orgId}:${threadId}`;
    if (this.cache.has(key)) {
      return this.cache.get(key) ?? null;
    }
    if (seen.has(key)) {
      this.logger.warn({ key }, 'thread audience cycle; sensitive frames will be dropped');
      return null;
    }
    const thread = await this.threads.findById(orgId, threadId);
    if (thread === undefined) {
      return null;
    }
    if (thread.kind === SUBAGENT_THREAD_KIND) {
      seen.add(key);
      if (!thread.parentThreadId) {
        this.logger.warn(
          { key },
          'subagent thread has no parent; sensitive frames will be dropped',
        );
        return null;
      }
      // Subagent threads inherit the parent's audience (and are not cached here,
      // so parent membership/visibility invalidation applies immediately).
      return await this.resolveWithParents(orgId, thread.parentThreadId, seen);
    }
    let audience: EventsWatchAudience | null;
    if (
      thread.kind === WORKFLOW_THREAD_KIND ||
      effectiveThreadVisibility(thread.kind, thread.visibility) === 'org'
    ) {
      // Hidden workflow threads are readable by every org actor with desk.read,
      // not only the agent actor that is seeded as their sole member.
      audience = ORG_AUDIENCE;
    } else {
      const members = await this.members.listByThread(orgId, threadId);
      audience =
        members.length === 0
          ? null
          : { kind: 'actors', actorIds: members.map((row) => row.actorId) };
    }
    this.remember(key, audience);
    return audience;
  }

  invalidate(orgId: string, threadId: string): void {
    this.cache.delete(`${orgId}:${threadId}`);
  }

  private remember(key: string, audience: EventsWatchAudience | null): void {
    if (this.cache.size >= MAX_CACHE_ENTRIES) {
      const oldest = this.cache.keys().next();
      if (!oldest.done) {
        this.cache.delete(oldest.value);
      }
    }
    this.cache.set(key, audience);
    if (audience === null) {
      this.logger.warn({ key }, 'thread audience unresolved; sensitive frames will be dropped');
    }
  }
}
