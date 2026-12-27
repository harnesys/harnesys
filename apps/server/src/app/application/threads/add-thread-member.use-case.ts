import { Injectable } from '@harnesys/brix';
import type { AddThreadMemberBody, ThreadSummary } from '@harnesys/contracts';
import { ActorDeparted, ActorNotFound } from '../../domain/actor/actor.error.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { ThreadMemberInvalid, ThreadNotFoundException } from '../../domain/thread/thread.error.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { ThreadAccessService } from './thread-access.service.ts';
import { ThreadAudienceResolver } from './thread-audience.resolver.ts';
import { ThreadBroadcastNotifier } from './thread-broadcast.notifier.ts';
import { ThreadSummaryAssembler } from './thread-summary.assembler.ts';

export interface AddThreadMemberRequest {
  orgId: string;
  threadId: string;
  principal: Principal;
  body: AddThreadMemberBody;
}

@Injectable()
export class AddThreadMemberUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly members: ThreadMemberRepositoryPort,
    private readonly actors: ActorDirectoryPort,
    private readonly access: ThreadAccessService,
    private readonly assembler: ThreadSummaryAssembler,
    private readonly audience: ThreadAudienceResolver,
    private readonly notifier: ThreadBroadcastNotifier,
  ) {}

  async execute(request: AddThreadMemberRequest): Promise<ThreadSummary> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread) {
      throw new ThreadNotFoundException(request.threadId);
    }
    const context = await this.access.assertManage(request.orgId, thread, request.principal);
    if (thread.kind === 'direct') {
      throw new ThreadMemberInvalid('direct thread membership is immutable');
    }
    if (thread.kind === 'issue') {
      throw new ThreadMemberInvalid(`a ${thread.kind} thread has exactly one runtime agent member`);
    }
    const actor = await this.actors.findById(request.orgId, request.body.actorId);
    if (actor === null) {
      throw new ActorNotFound(request.body.actorId);
    }
    if (actor.status === 'departed') {
      throw new ActorDeparted(actor.id);
    }
    if (thread.kind === 'chat') {
      const memberIds = new Set(context.members.map((row) => row.actorId));
      const hasOtherSameKind = (await this.actors.listAll(request.orgId)).some(
        (candidate) =>
          candidate.kind === actor.kind && candidate.id !== actor.id && memberIds.has(candidate.id),
      );
      if (hasOtherSameKind) {
        throw new ThreadMemberInvalid(
          actor.kind === 'user'
            ? 'a chat thread holds one person; create a group thread for more people'
            : 'a chat thread holds one agent; create a group thread for more agents',
        );
      }
    }
    await this.members.ensure({
      orgId: request.orgId,
      threadId: thread.id,
      actorId: actor.id,
      role: request.body.role ?? 'member',
      joinedAt: new Date().toISOString(),
    });
    this.audience.invalidate(request.orgId, thread.id);
    const summary = await this.assembler.execute({
      orgId: request.orgId,
      thread,
      ...(context.actor === undefined ? {} : { actorId: context.actor.id }),
    });
    await this.notifier.publishSummary(request.orgId, summary);
    return summary;
  }
}
