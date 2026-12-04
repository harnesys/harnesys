import type { ThreadReadStateRecord } from './thread.ts';

export abstract class ThreadReadStateRepositoryPort {
  abstract find(
    orgId: string,
    threadId: string,
    actorId: string,
  ): Promise<ThreadReadStateRecord | undefined>;
  abstract listByThreads(orgId: string, threadIds: string[]): Promise<ThreadReadStateRecord[]>;
  abstract markRead(
    orgId: string,
    threadId: string,
    actorId: string,
    at: string,
  ): Promise<ThreadReadStateRecord>;
  abstract setMuted(
    orgId: string,
    threadId: string,
    actorId: string,
    mutedAt: string | null,
  ): Promise<ThreadReadStateRecord>;
}
