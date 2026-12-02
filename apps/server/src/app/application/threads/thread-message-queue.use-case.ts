import { HttpException, Injectable } from '@harnesys/brix';
import type { Attachment } from 'harnesys';
import type { ThreadQueueEnqueueBody } from '../../api/rest/thread-message-queue.schema.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import {
  ThreadNotFoundException,
  ThreadValidationException,
} from '../../domain/thread/thread.error.ts';
import type { ThreadRecord } from '../../domain/thread/thread.ts';
import { ThreadAgentRepositoryPort } from '../../domain/thread/thread-agent-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import type { QueuedThreadMessage } from '../../infra/org-sqlite/thread-message-queue.store.ts';
import {
  deleteQueuedThreadMessage,
  enqueueThreadMessage,
  listQueuedThreadMessages,
} from '../../infra/org-sqlite/thread-message-queue.store.ts';
import { PersistenceProvider } from '../../infra/persistence/persistence-provider.ts';

export interface ThreadMessageQueueResponse {
  items: QueuedThreadMessage[];
}

export interface ThreadMessageQueueRequest {
  orgId: string;
  threadId: string;
}

export interface ThreadMessageEnqueueRequest extends ThreadMessageQueueRequest {
  body: ThreadQueueEnqueueBody;
}

export interface ThreadMessageQueueItemRequest extends ThreadMessageQueueRequest {
  itemId: string;
}

@Injectable()
export class ThreadMessageQueueUseCase {
  constructor(
    private readonly persistence: PersistenceProvider,
    private readonly executor: LocalExecutorPort,
    private readonly transactions: OrgTransactionPort,
    private readonly threads: ThreadRepositoryPort,
    private readonly threadAgents: ThreadAgentRepositoryPort,
  ) {}

  async enqueue(request: ThreadMessageEnqueueRequest): Promise<ThreadMessageQueueResponse> {
    const thread = await this.assertThread(request.orgId, request.threadId);
    const agentId = (await this.threadAgents.listByThread(request.orgId, thread.id))[0]?.agentId;
    if (!agentId) {
      throw new ThreadValidationException('thread has no agent');
    }
    const uploaded = (request.body.attachments ?? []) as Attachment[];
    await this.transactions.runInTransaction(request.orgId, () =>
      enqueueThreadMessage(this.transactions, this.persistence, request.orgId, {
        threadId: request.threadId,
        text: request.body.text,
        targetAgentIds: [agentId],
        ...(uploaded.length > 0 ? { attachments: uploaded } : {}),
        ...(request.body.origin ? { origin: request.body.origin } : {}),
        ...(request.body.clientEventId ? { clientEventId: request.body.clientEventId } : {}),
        ...(request.body.quote ? { quote: request.body.quote } : {}),
      }),
    );
    await this.executor.drainMessageQueue(request.orgId, request.threadId);
    return this.list(request);
  }

  async deliver(request: ThreadMessageQueueItemRequest): Promise<ThreadMessageQueueResponse> {
    const queued = await listQueuedThreadMessages(
      this.persistence,
      request.orgId,
      request.threadId,
    );
    if (!queued.some((item) => item.itemId === request.itemId)) {
      throw new HttpException(
        404,
        'QUEUE_ITEM_NOT_FOUND',
        `queued message not found or already delivered: ${request.itemId}`,
      );
    }
    const result = await this.executor.drainMessageQueue(request.orgId, request.threadId);
    if (result.status === 'busy' && result.reason === 'pending_ask') {
      throw new HttpException(409, 'pending_ask', `thread ${request.threadId} has a pending ask`);
    }
    return this.list(request);
  }

  async list(request: ThreadMessageQueueRequest): Promise<ThreadMessageQueueResponse> {
    const items = await listQueuedThreadMessages(this.persistence, request.orgId, request.threadId);
    return { items };
  }

  async remove(request: ThreadMessageQueueItemRequest): Promise<void> {
    const removed = await deleteQueuedThreadMessage(
      this.persistence,
      request.orgId,
      request.threadId,
      request.itemId,
    );
    if (removed.length === 0) {
      throw new HttpException(
        404,
        'QUEUE_ITEM_NOT_FOUND',
        `queued message not found or already delivered: ${request.itemId}`,
      );
    }
  }

  private async assertThread(orgId: string, threadId: string): Promise<ThreadRecord> {
    const thread = await this.threads.findById(orgId, threadId);
    if (!thread) {
      throw new ThreadNotFoundException(threadId);
    }
    if (thread.kind === 'group') {
      throw new ThreadValidationException('steering is not available in group threads');
    }
    return thread;
  }
}
