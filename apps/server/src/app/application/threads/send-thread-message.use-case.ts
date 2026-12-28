import { Injectable } from '@harnesys/brix';
import type { AcceptedRunResponse, MessageQuote } from '@harnesys/contracts';
import type { Attachment, SessionEvent } from 'harnesys';
import { OrgAudit } from '../../domain/fleet/org-audit.port.ts';
import { IssueThreadRunGatePort } from '../../domain/issue/issue-thread-run-gate.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import {
  ThreadInvariantException,
  ThreadNotFoundException,
  ThreadValidationException,
} from '../../domain/thread/thread.error.ts';
import { ThreadEventsPort } from '../../domain/thread/thread-events.port.ts';
import { ThreadMessageQueuePort } from '../../domain/thread/thread-message-queue.port.ts';
import type {
  EnqueueThreadMessageInput,
  ThreadConversationEvent,
} from '../../domain/thread/thread-message-queue.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { attributedRun, auditRunStart, type RunStartAttribution } from './run-attribution.ts';
import { ThreadMentionNotifier } from './thread-mention.notifier.ts';

export interface SendThreadMessageRequest {
  orgId: string;
  threadId: string;
  text: string;
  attachments?: Attachment[];
  origin?: string;
  clientEventId?: string;
  mode?: string;
  quote?: MessageQuote;
  author?: {
    provider: string;
    providerUserId: string;
    displayName: string;
    actorId?: string;
  };
  targetAgentIds: string[];
  mentionedActorIds?: string[];
  attribution: RunStartAttribution;
  triggerId?: string;
}

@Injectable()
export class SendThreadMessageUseCase {
  constructor(
    private readonly queue: ThreadMessageQueuePort,
    private readonly threads: ThreadRepositoryPort,
    private readonly executor: LocalExecutorPort,
    private readonly audit: OrgAudit,
    private readonly threadEvents: ThreadEventsPort,
    private readonly mentions: ThreadMentionNotifier,
    private readonly runGate: IssueThreadRunGatePort,
  ) {}

  async execute(request: SendThreadMessageRequest): Promise<AcceptedRunResponse> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread) {
      throw new ThreadNotFoundException(request.threadId);
    }
    if ((thread.archivedAt ?? null) !== null) {
      throw new ThreadValidationException(
        `thread ${thread.id} is archived; restore the thread before sending a message`,
      );
    }
    if (!(await this.runGate.canStartRun(request.orgId, thread.id))) {
      throw new ThreadValidationException(
        `thread ${thread.id} belongs to a closed or archived issue; reopen or restore the issue before starting a run`,
      );
    }
    const enqueued = await this.queue.enqueue(request.orgId, queueInputOf(request));
    const threadSeq = enqueued.result.threadSeq;
    if (threadSeq === null) {
      throw new ThreadInvariantException(`send stored no message for thread ${thread.id}`, {
        threadId: thread.id,
      });
    }
    if (enqueued.event !== undefined) {
      this.threadEvents.emit(request.orgId, {
        type: 'events',
        threadId: thread.id,
        events: [toUserEvent(enqueued.event)],
      });
    }
    if (!enqueued.result.duplicate) {
      await this.notifyMentions(request, thread.id, thread.title, threadSeq);
    }
    await this.threads.touch(request.orgId, thread.id);
    if (enqueued.result.duplicate) {
      return storedResponse(thread.id, threadSeq, 'duplicate');
    }
    if (request.targetAgentIds.length === 0) {
      return storedResponse(thread.id, threadSeq, 'no_responder');
    }
    const drained = await this.executor.drainMessageQueue(request.orgId, thread.id);
    if (drained.status !== 'delivered') {
      return storedResponse(thread.id, threadSeq, 'deferred');
    }
    await auditRunStart(this.audit, {
      orgId: request.orgId,
      runId: drained.runId,
      attribution: attributedRun(request.attribution, null),
      triggerId: request.triggerId ?? thread.id,
    });
    return { status: 'queued', runId: drained.runId, threadId: thread.id };
  }

  private async notifyMentions(
    request: SendThreadMessageRequest,
    threadId: string,
    title: string,
    threadSeq: number,
  ): Promise<void> {
    const mentioned = request.mentionedActorIds ?? [];
    if (mentioned.length === 0) {
      return;
    }
    await this.mentions.notify({
      orgId: request.orgId,
      thread: { id: threadId, title },
      messageId: `${threadId}:${threadSeq}`,
      mentionedActorIds: mentioned,
      authorName: request.author?.displayName ?? 'Someone',
      text: request.text,
    });
  }
}

function queueInputOf(request: SendThreadMessageRequest): EnqueueThreadMessageInput {
  return {
    threadId: request.threadId,
    text: request.text,
    ...(request.attachments && request.attachments.length > 0
      ? { attachments: request.attachments }
      : {}),
    ...(request.origin ? { origin: request.origin } : {}),
    ...(request.clientEventId ? { clientEventId: request.clientEventId } : {}),
    ...(request.mode ? { mode: request.mode } : {}),
    ...(request.quote ? { quote: request.quote } : {}),
    ...(request.author ? { author: request.author } : {}),
    ...(request.mentionedActorIds && request.mentionedActorIds.length > 0
      ? { mentionedActorIds: request.mentionedActorIds }
      : {}),
    targetAgentIds: request.targetAgentIds,
    threadScoped: true,
  };
}

function storedResponse(
  threadId: string,
  threadSeq: number,
  reason: 'duplicate' | 'deferred' | 'no_responder',
): AcceptedRunResponse {
  return { status: 'stored', reason, threadId, threadSeq };
}

function toUserEvent(row: ThreadConversationEvent): SessionEvent {
  return {
    ...row.metadata,
    type: 'user',
    threadSeq: row.threadSeq,
    conversational: true,
  } as SessionEvent;
}
