import { Injectable } from '@harnesys/brix';
import type { CreateDirectThreadBody, ThreadPublic } from '@harnesys/contracts';
import { ActorDeparted, ActorNotFound } from '../../domain/actor/actor.error.ts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { EventBusPort } from '../../domain/events/event-bus.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import {
  ThreadConflictException,
  ThreadNotFoundException,
  ThreadValidationException,
} from '../../domain/thread/thread.error.ts';
import { dmKeyOf, type ThreadRecord } from '../../domain/thread/thread.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { ThreadReadStateRepositoryPort } from '../../domain/thread/thread-read-state-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { CollaborationActorResolver } from '../actors/collaboration-actor.resolver.ts';
import { CreateThreadUseCase } from './create-thread.use-case.ts';
import { ThreadAccessService } from './thread-access.service.ts';
import { ThreadBroadcastNotifier } from './thread-broadcast.notifier.ts';
import { ThreadSummaryAssembler } from './thread-summary.assembler.ts';

export interface CreateDirectThreadRequest {
  orgId: string;
  principal: Principal;
  body: CreateDirectThreadBody;
}

@Injectable()
export class CreateDirectThreadUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly members: ThreadMemberRepositoryPort,
    private readonly readStates: ThreadReadStateRepositoryPort,
    private readonly actors: ActorDirectoryPort,
    private readonly actorResolver: CollaborationActorResolver,
    private readonly createThread: CreateThreadUseCase,
    private readonly assembler: ThreadSummaryAssembler,
    private readonly transactions: OrgTransactionPort,
    private readonly events: EventBusPort,
    private readonly access: ThreadAccessService,
    private readonly notifier: ThreadBroadcastNotifier,
  ) {}

  async execute(request: CreateDirectThreadRequest): Promise<ThreadPublic> {
    await this.access.assertCreate(request.orgId, request.principal);
    const caller = await this.requireCaller(request.orgId, request.principal);
    const target = await this.requireTarget(request.orgId, request.body.actorId);
    if (target.id === caller.id) {
      throw new ThreadValidationException('a direct thread needs two different people');
    }
    if (target.kind === 'agent') {
      return this.openAgentChat(request, caller, target);
    }
    return this.openPersonDirect(request, caller, target);
  }

  private async openPersonDirect(
    request: CreateDirectThreadRequest,
    caller: ActorRecord,
    target: ActorRecord,
  ): Promise<ThreadPublic> {
    const dmKey = dmKeyOf([caller.id, target.id]);
    const existing = await this.threads.findByDmKey(request.orgId, dmKey);
    if (existing !== undefined) {
      return this.publicOf(request.orgId, existing.id, caller.id);
    }
    const now = new Date().toISOString();
    const threadId = crypto.randomUUID();
    let thread: ThreadRecord;
    try {
      thread = await this.transactions.runInTransaction(request.orgId, async () => {
        const created = await this.threads.insert({
          id: threadId,
          orgId: request.orgId,
          title: request.body.title?.trim() || target.displayName,
          kind: 'direct',
          visibility: 'members',
          dmKey,
          policy: { version: 2, responderMode: 'auto' },
          lastThreadSeq: 0,
          conversationCount: 0,
          parentThreadId: null,
          forkAt: null,
          inheritedEventCount: 0,
          metadata: {},
          runProfileId: null,
          workspaceRef: null,
          createdAt: now,
          updatedAt: now,
        });
        for (const actor of [caller, target]) {
          await this.members.ensure({
            orgId: request.orgId,
            threadId: created.id,
            actorId: actor.id,
            role: 'member',
            joinedAt: now,
          });
        }
        await this.readStates.markRead(request.orgId, created.id, caller.id, now);
        return created;
      });
    } catch (error) {
      if (error instanceof ThreadConflictException) {
        const raced = await this.threads.findByDmKey(request.orgId, dmKey);
        if (raced !== undefined) {
          return this.publicOf(request.orgId, raced.id, caller.id);
        }
      }
      throw error;
    }
    this.events.publish(request.orgId, 'platform:threads:created', {
      orgId: request.orgId,
      threadId: thread.id,
      title: thread.title,
      kind: 'direct',
      agentId: null,
      createdAt: now,
    });
    await this.notifier.publishThread(request.orgId, thread);
    return this.publicOf(request.orgId, thread.id, caller.id);
  }

  private async openAgentChat(
    request: CreateDirectThreadRequest,
    caller: ActorRecord,
    target: ActorRecord,
  ): Promise<ThreadPublic> {
    const existing = await this.threads.findLatestChatWithAgent(
      request.orgId,
      caller.id,
      target.refId,
    );
    if (existing !== undefined) {
      return this.publicOf(request.orgId, existing.id, caller.id);
    }
    const created = await this.createThread.execute({
      orgId: request.orgId,
      principal: request.principal,
      body: {
        agentId: target.refId,
        kind: 'chat',
        ...(request.body.title === undefined ? {} : { title: request.body.title }),
      },
    });
    return created;
  }

  private async publicOf(orgId: string, threadId: string, actorId: string): Promise<ThreadPublic> {
    const thread = await this.threads.findById(orgId, threadId);
    if (thread === undefined) {
      throw new ThreadNotFoundException(threadId);
    }
    const summary = await this.assembler.execute({ orgId, thread, actorId });
    return { ...summary, events: [], inheritedEventCount: 0 };
  }

  private async requireCaller(orgId: string, principal: Principal): Promise<ActorRecord> {
    const actorId = await this.actorResolver.resolveRequired({ orgId, principal });
    const actor = await this.actors.findById(orgId, actorId);
    if (actor === null) {
      throw new ActorNotFound(actorId);
    }
    return actor;
  }

  private async requireTarget(orgId: string, actorId: string): Promise<ActorRecord> {
    const actor = await this.actors.findById(orgId, actorId);
    if (actor === null) {
      throw new ActorNotFound(actorId);
    }
    if (actor.status === 'departed') {
      throw new ActorDeparted(actorId);
    }
    return actor;
  }
}
