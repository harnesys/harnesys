import type {
  ThreadParticipantInsert,
  ThreadParticipantRecord,
  ThreadParticipantRole,
} from './thread.ts';

export abstract class ThreadParticipantRepositoryPort {
  abstract listByThread(orgId: string, threadId: string): Promise<ThreadParticipantRecord[]>;
  abstract listByThreads(orgId: string, threadIds: string[]): Promise<ThreadParticipantRecord[]>;
  abstract findById(
    orgId: string,
    threadId: string,
    id: string,
  ): Promise<ThreadParticipantRecord | undefined>;
  abstract findByUserId(
    orgId: string,
    threadId: string,
    userId: string,
  ): Promise<ThreadParticipantRecord | undefined>;
  abstract ensure(rec: ThreadParticipantInsert): Promise<ThreadParticipantRecord>;
  abstract setRole(
    orgId: string,
    threadId: string,
    id: string,
    role: ThreadParticipantRole,
  ): Promise<void>;
  abstract touchSeen(
    orgId: string,
    threadId: string,
    providerUserId: string,
    at: string,
  ): Promise<void>;
  abstract remove(orgId: string, threadId: string, id: string): Promise<void>;
}
