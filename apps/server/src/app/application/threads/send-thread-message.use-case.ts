import { Injectable } from '@harnesys/brix';
import type { AcceptedRunResponse, MessageQuote } from '@harnesys/contracts';
import type { Attachment, SessionEvent } from 'harnesys';
import { OrgAudit } from '../../domain/fleet/org-audit.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import {
  ThreadInvariantException,
  ThreadNotFoundException,
} from '../../domain/thread/thread.error.ts';
import { ThreadEventsPort } from '../../domain/thread/thread-events.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import {
  type EnqueueThreadMessageResult,
  enqueueThreadMessage,
} from '../../infra/org-sqlite/thread-message-queue.store.ts';
import {
  type ConversationalEventRow,
  getThreadEventRow,
  type ThreadAuthor,
} from '../../infra/org-sqlite/thread-transcript.store.ts';
import { PersistenceProvider } from '../../infra/persistence/persistence-provider.ts';
import { attributedRun, auditRunStart, type RunStartAttribution } from './run-attribution.ts';

export interface SendThreadMessageRequest {
  orgId: string;
  threadId: string;
  text: string;
  attachments?: Attachment[];
  origin?: string;
  clientEventId?: string;
  mode?: string;
  quote?: MessageQuote;
  author?: ThreadAuthor;
  targetAgentIds: string[];
  attribution: RunStartAttribution;
  triggerId?: string;
}

@Injectable()
export class SendThreadMessageUseCase {
  constructor(
    private readonly persistence: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
    private readonly threads: ThreadRepositoryPort,
    private readonly executor: LocalExecutorPort,
    private readonly audit: OrgAudit,
    private readonly threadEvents: ThreadEventsPort,
  ) {}

  async execute(request: SendThreadMessageRequest): Promise<AcceptedRunResponse> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread) {
      throw new ThreadNotFoundException(request.threadId);
    }
    const attachments = request.attachments ?? [];
    const enqueued = await this.transactions.runInTransaction(request.orgId, () =>
      enqueueUserMessage(
        this.transactions,
        this.persistence,
        request.orgId,
        thread.id,
        request,
        attachments,
      ),
    );
    const threadSeq = enqueued.result.threadSeq;
    if (threadSeq === null) {
      throw new ThreadInvariantException(`send stored no message for thread ${thread.id}`, {
        threadId: thread.id,
      });
    }
    if (enqueued.row !== undefined) {
      this.threadEvents.emit(request.orgId, {
        type: 'events',
        threadId: thread.id,
        events: [toUserEvent(enqueued.row)],
      });
    }
    await this.threads.touch(request.orgId, thread.id);
    if (enqueued.result.duplicate) {
      return { status: 'stored', reason: 'duplicate', threadId: thread.id, threadSeq };
    }
    if (request.targetAgentIds.length === 0) {
      return { status: 'stored', reason: 'no_responder', threadId: thread.id, threadSeq };
    }
    const drained = await this.executor.drainMessageQueue(request.orgId, thread.id);
    if (drained.status !== 'delivered') {
      return { status: 'stored', reason: 'deferred', threadId: thread.id, threadSeq };
    }
    await auditRunStart(this.audit, {
      orgId: request.orgId,
      runId: drained.runId,
      attribution: attributedRun(request.attribution, null),
      triggerId: request.triggerId ?? thread.id,
    });
    return { status: 'queued', runId: drained.runId, threadId: thread.id };
  }
}

async function enqueueUserMessage(
  transactions: OrgTransactionPort,
  persistence: PersistenceProvider,
  orgId: string,
  threadId: string,
  request: SendThreadMessageRequest,
  attachments: Attachment[],
): Promise<{ result: EnqueueThreadMessageResult; row?: ConversationalEventRow }> {
  const result = await enqueueThreadMessage(transactions, persistence, orgId, {
    threadId,
    text: request.text,
    ...(attachments.length > 0 ? { attachments } : {}),
    ...(request.origin ? { origin: request.origin } : {}),
    ...(request.clientEventId ? { clientEventId: request.clientEventId } : {}),
    ...(request.mode ? { mode: request.mode } : {}),
    ...(request.quote ? { quote: request.quote } : {}),
    ...(request.author ? { author: request.author } : {}),
    targetAgentIds: request.targetAgentIds,
    threadScoped: true,
  });
  if (result.threadSeq === null) {
    return { result };
  }
  const row = await getThreadEventRow(persistence, orgId, threadId, result.threadSeq);
  return row === undefined ? { result } : { result, row };
}

function toUserEvent(row: ConversationalEventRow): SessionEvent {
  return {
    ...row.metadata,
    type: 'user',
    threadSeq: row.threadSeq,
    conversational: true,
  } as SessionEvent;
}
