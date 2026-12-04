import type { ThreadMemberInsert, ThreadMemberRecord, ThreadMemberRole } from './thread.ts';

export abstract class ThreadMemberRepositoryPort {
  abstract listByThread(orgId: string, threadId: string): Promise<ThreadMemberRecord[]>;
  abstract listByThreads(orgId: string, threadIds: string[]): Promise<ThreadMemberRecord[]>;
  abstract listThreadIdsByActor(orgId: string, actorId: string): Promise<string[]>;
  abstract find(
    orgId: string,
    threadId: string,
    actorId: string,
  ): Promise<ThreadMemberRecord | undefined>;
  abstract ensure(rec: ThreadMemberInsert): Promise<ThreadMemberRecord>;
  abstract setRole(
    orgId: string,
    threadId: string,
    actorId: string,
    role: ThreadMemberRole,
  ): Promise<ThreadMemberRecord>;
  abstract remove(orgId: string, threadId: string, actorId: string): Promise<void>;
}
