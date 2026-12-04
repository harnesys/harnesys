import type {
  EnqueuedThreadMessage,
  EnqueueThreadMessageInput,
  QueuedThreadMessage,
} from './thread-message-queue.ts';

export abstract class ThreadMessageQueuePort {
  abstract enqueue(orgId: string, input: EnqueueThreadMessageInput): Promise<EnqueuedThreadMessage>;
  abstract list(
    orgId: string,
    threadId: string,
    targetAgentId?: string,
  ): Promise<QueuedThreadMessage[]>;
  abstract remove(orgId: string, threadId: string, itemId: string): Promise<string[]>;
}
