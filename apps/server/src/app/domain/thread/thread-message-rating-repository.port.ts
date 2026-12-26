import type {
  ThreadMessageRatingMessage,
  ThreadMessageRatingRecord,
  ThreadMessageRatingUpsert,
} from './thread-message-rating.ts';

export abstract class ThreadMessageRatingRepositoryPort {
  abstract listByActor(
    orgId: string,
    threadId: string,
    actorId: string,
  ): Promise<ThreadMessageRatingRecord[]>;
  abstract listByThread(orgId: string, threadId: string): Promise<ThreadMessageRatingRecord[]>;
  abstract findMessages(
    orgId: string,
    threadId: string,
    threadSeqs: readonly number[],
  ): Promise<ThreadMessageRatingMessage[]>;
  abstract findEventType(
    orgId: string,
    threadId: string,
    threadSeq: number,
  ): Promise<string | null>;
  abstract upsert(input: ThreadMessageRatingUpsert): Promise<ThreadMessageRatingRecord>;
  abstract delete(
    orgId: string,
    threadId: string,
    threadSeq: number,
    actorId: string,
  ): Promise<boolean>;
}
