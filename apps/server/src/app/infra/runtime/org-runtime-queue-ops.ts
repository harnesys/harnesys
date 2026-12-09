import type { SessionEvent } from 'harnesys';
import type {
  EnqueueLocalThreadMessageInput,
  EnqueueLocalThreadMessageResult,
  ThreadQueueDrainResult,
} from '../../domain/thread/local-executor.port.ts';
import {
  enqueueThreadMessage,
  listQueuedThreadMessages,
  type QueuedThreadMessage,
} from '../org-sqlite/thread-message-queue.store.ts';
import type { OrgStoreScope } from './org-runtime.types.ts';

export function drainThreadQueueSoon(
  drain: (threadId: string) => Promise<ThreadQueueDrainResult>,
  kick: () => void,
  threadId: string,
): void {
  void drain(threadId)
    .then((result) => {
      if (result.status === 'busy') {
        kick();
      }
    })
    .catch(() => {});
}
function queuedUserEventOf(input: EnqueueLocalThreadMessageInput, threadSeq: number): SessionEvent {
  return {
    type: 'user',
    threadSeq,
    text: input.text,
    ...(input.attachments && input.attachments.length > 0
      ? { attachments: input.attachments }
      : {}),
    ...(input.origin != null ? { origin: input.origin } : {}),
    ...(input.clientEventId != null ? { clientEventId: input.clientEventId } : {}),
    ...(input.quote != null ? { quote: input.quote } : {}),
    ...(input.mentionedActorIds && input.mentionedActorIds.length > 0
      ? { mentionedActorIds: input.mentionedActorIds }
      : {}),
  } as SessionEvent;
}

export interface RuntimeQueueOps {
  enqueueMessage(input: EnqueueLocalThreadMessageInput): Promise<EnqueueLocalThreadMessageResult>;
  listThreadQueue(threadId: string, limit?: number): Promise<QueuedThreadMessage[]>;
}

export function queueOpsOf(
  { transactions, persistence, orgId }: OrgStoreScope,
  drain: (threadId: string) => Promise<ThreadQueueDrainResult>,
  kick: () => void,
  publishThreadEvent?: (threadId: string, event: SessionEvent) => void,
): RuntimeQueueOps {
  return {
    enqueueMessage: async (input) => {
      const result = await enqueueThreadMessage(transactions, persistence, orgId, input);
      if (!result.duplicate && result.threadSeq !== null && publishThreadEvent !== undefined) {
        publishThreadEvent(input.threadId, queuedUserEventOf(input, result.threadSeq));
      }
      drainThreadQueueSoon(drain, kick, input.threadId);
      return result;
    },
    listThreadQueue: async (threadId, limit) =>
      (await listQueuedThreadMessages(persistence, orgId, threadId)).slice(0, limit),
  };
}
