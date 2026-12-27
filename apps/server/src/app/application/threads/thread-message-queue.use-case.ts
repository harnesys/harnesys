import { HttpException, Injectable } from '@harnesys/brix';
import type { Attachment } from 'harnesys';
import type { ThreadQueueEnqueueBody } from '../../api/rest/thread-message-queue.schema.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { IssueThreadRunGatePort } from '../../domain/issue/issue-thread-run-gate.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { memberIdByName, resolveResponders } from '../../domain/thread/responder-policy.ts';
import {
  ThreadNotFoundException,
  ThreadValidationException,
} from '../../domain/thread/thread.error.ts';
import type { ThreadRecord } from '../../domain/thread/thread.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { ThreadMessageQueuePort } from '../../domain/thread/thread-message-queue.port.ts';
import type { QueuedThreadMessage } from '../../domain/thread/thread-message-queue.ts';
import { allowsMentions } from '../../domain/thread/thread-policy.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { agentMembersOf } from '../../domain/thread/thread-roster.ts';
import { ThreadAccessService } from './thread-access.service.ts';
import { ThreadMentionNotifier } from './thread-mention.notifier.ts';
import { loadThreadRoster } from './thread-roster.helpers.ts';

export interface ThreadMessageQueueResponse {
  items: QueuedThreadMessage[];
}

export interface ThreadMessageQueueRequest {
  orgId: string;
  threadId: string;
  principal: Principal;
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
    private readonly queue: ThreadMessageQueuePort,
    private readonly executor: LocalExecutorPort,
    private readonly threads: ThreadRepositoryPort,
    private readonly members: ThreadMemberRepositoryPort,
    private readonly actors: ActorDirectoryPort,
    private readonly access: ThreadAccessService,
    private readonly mentions: ThreadMentionNotifier,
    private readonly runGate: IssueThreadRunGatePort,
  ) {}

  async enqueue(request: ThreadMessageEnqueueRequest): Promise<ThreadMessageQueueResponse> {
    const thread = await this.assertThread(request.orgId, request.threadId);
    await this.access.assertWrite(request.orgId, thread, request.principal);
    if (!(await this.runGate.canStartRun(request.orgId, thread.id))) {
      throw new ThreadValidationException(
        `thread ${thread.id} belongs to a closed issue; reopen the issue before sending a message`,
      );
    }
    if (request.body.mentionedActorIds !== undefined) {
      await this.access.assertMentionTargets(
        request.orgId,
        thread.id,
        request.body.mentionedActorIds,
      );
    }
    const targetAgentId = await this.targetAgent(request, thread);
    const uploaded = (request.body.attachments ?? []) as Attachment[];
    const enqueued = await this.queue.enqueue(request.orgId, {
      threadId: request.threadId,
      text: request.body.text,
      targetAgentIds: [targetAgentId],
      ...(uploaded.length > 0 ? { attachments: uploaded } : {}),
      ...(request.body.origin ? { origin: request.body.origin } : {}),
      ...(request.body.clientEventId ? { clientEventId: request.body.clientEventId } : {}),
      ...(request.body.quote ? { quote: request.body.quote } : {}),
      ...(request.body.mentionedActorIds && request.body.mentionedActorIds.length > 0
        ? { mentionedActorIds: request.body.mentionedActorIds }
        : {}),
    });
    const itemId = enqueued.result.itemIds[0];
    if (
      itemId !== undefined &&
      request.body.mentionedActorIds !== undefined &&
      request.body.mentionedActorIds.length > 0
    ) {
      await this.notifyMentions(request, thread, itemId);
    }
    await this.executor.drainMessageQueue(request.orgId, request.threadId);
    return this.list({ ...request, principal: request.principal });
  }

  async deliver(request: ThreadMessageQueueItemRequest): Promise<ThreadMessageQueueResponse> {
    const thread = await this.assertThread(request.orgId, request.threadId);
    await this.access.assertWrite(request.orgId, thread, request.principal);
    if (!(await this.runGate.canStartRun(request.orgId, thread.id))) {
      throw new ThreadValidationException(
        `thread ${thread.id} belongs to a closed issue; reopen the issue before sending a message`,
      );
    }
    const queued = await this.queue.list(request.orgId, request.threadId);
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
    return this.list({ ...request, principal: request.principal });
  }

  async list(request: ThreadMessageQueueRequest): Promise<ThreadMessageQueueResponse> {
    const thread = await this.assertThread(request.orgId, request.threadId);
    await this.access.assertRead(request.orgId, thread, request.principal);
    const items = await this.queue.list(request.orgId, request.threadId);
    return { items };
  }

  async remove(request: ThreadMessageQueueItemRequest): Promise<void> {
    const thread = await this.assertThread(request.orgId, request.threadId);
    await this.access.assertWrite(request.orgId, thread, request.principal);
    const removed = await this.queue.remove(request.orgId, request.threadId, request.itemId);
    if (removed.length === 0) {
      throw new HttpException(
        404,
        'QUEUE_ITEM_NOT_FOUND',
        `queued message not found or already delivered: ${request.itemId}`,
      );
    }
  }

  private async targetAgent(
    request: ThreadMessageEnqueueRequest,
    thread: ThreadRecord,
  ): Promise<string> {
    const roster = await loadThreadRoster(
      { members: this.members, actors: this.actors },
      request.orgId,
      thread.id,
    );
    const agentMembers = agentMembersOf(roster).filter((member) => member.status === 'active');
    if (agentMembers.length === 0) {
      throw new ThreadValidationException(
        `thread ${thread.id} has no active agent member to steer; add an agent in thread settings first`,
      );
    }
    const memberIds = new Set(agentMembers.map((member) => member.agentId));
    const responderMembers = agentMembers.map((member) => ({
      id: member.agentId,
      name: member.name,
    }));
    const explicitAgentIds = (request.body.mentionedActorIds ?? []).flatMap((actorId) => {
      const actor = roster.actorsById.get(actorId);
      return actor?.kind === 'agent' && memberIds.has(actor.refId) ? [actor.refId] : [];
    });
    const repliedToAgentId =
      request.body.quote === undefined
        ? null
        : (memberIdByName(request.body.quote.author, responderMembers) ?? null);
    const responders = resolveResponders({
      text: request.body.text,
      explicitAgentIds,
      parseTextMentions: request.body.mentionedActorIds === undefined,
      repliedToAgentId,
      members: responderMembers,
      autoReplyAgentId: thread.autoReplyAgentId,
      allowMentions: allowsMentions(thread.policy),
      autoFallback: true,
      singleAgentId: agentMembers.length === 1 ? (agentMembers[0]?.agentId ?? null) : null,
    });
    const target = responders[0] ?? agentMembers[0]?.agentId;
    if (target === undefined) {
      throw new ThreadValidationException(
        `thread ${thread.id} has no agent member to steer; add an agent in thread settings first`,
      );
    }
    return target;
  }

  private async notifyMentions(
    request: ThreadMessageEnqueueRequest,
    thread: ThreadRecord,
    itemId: string,
  ): Promise<void> {
    const actor = await this.access.resolveUserActor(request.orgId, request.principal);
    await this.mentions.notify({
      orgId: request.orgId,
      thread,
      messageId: `queue:${itemId}`,
      mentionedActorIds: request.body.mentionedActorIds ?? [],
      authorName: actor?.displayName ?? 'Someone',
      text: request.body.text,
    });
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
