import { Injectable } from '@harnesys/brix';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { ThreadMessageQueuePort } from '../../domain/thread/thread-message-queue.port.ts';
import type {
  EnqueuedThreadMessage,
  EnqueueThreadMessageInput,
  QueuedThreadMessage,
} from '../../domain/thread/thread-message-queue.ts';
import {
  deleteQueuedThreadMessage,
  enqueueThreadMessage,
  listQueuedThreadMessages,
} from '../org-sqlite/thread-message-queue.store.ts';
import { getThreadEventRow } from '../org-sqlite/thread-transcript.store.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';

@Injectable()
export class ThreadMessageQueueAdapter extends ThreadMessageQueuePort {
  constructor(
    private readonly transactions: OrgTransactionPort,
    private readonly persistence: PersistenceProvider,
  ) {
    super();
  }

  async enqueue(orgId: string, input: EnqueueThreadMessageInput): Promise<EnqueuedThreadMessage> {
    const result = await enqueueThreadMessage(this.transactions, this.persistence, orgId, input);
    if (result.threadSeq === null) {
      return { result };
    }
    const event = await getThreadEventRow(
      this.persistence,
      orgId,
      input.threadId,
      result.threadSeq,
    );
    return event === undefined ? { result } : { result, event };
  }

  list(orgId: string, threadId: string, targetAgentId?: string): Promise<QueuedThreadMessage[]> {
    return listQueuedThreadMessages(this.persistence, orgId, threadId, targetAgentId);
  }

  remove(orgId: string, threadId: string, itemId: string): Promise<string[]> {
    return deleteQueuedThreadMessage(this.persistence, orgId, threadId, itemId);
  }
}
