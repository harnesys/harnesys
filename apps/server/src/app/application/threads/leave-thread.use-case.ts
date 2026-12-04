import { Injectable } from '@harnesys/brix';
import type { ThreadSummary } from '@harnesys/contracts';
import { ActorNotFound } from '../../domain/actor/actor.error.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { ThreadNotFoundException } from '../../domain/thread/thread.error.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { CollaborationActorResolver } from '../actors/collaboration-actor.resolver.ts';
import { RemoveThreadMemberUseCase } from './remove-thread-member.use-case.ts';

export interface LeaveThreadRequest {
  orgId: string;
  threadId: string;
  principal: Principal;
}

@Injectable()
export class LeaveThreadUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly actors: ActorDirectoryPort,
    private readonly actorResolver: CollaborationActorResolver,
    private readonly removeMember: RemoveThreadMemberUseCase,
  ) {}

  async execute(request: LeaveThreadRequest): Promise<ThreadSummary> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread) {
      throw new ThreadNotFoundException(request.threadId);
    }
    const actorId = await this.actorResolver.resolveRequired({
      orgId: request.orgId,
      principal: request.principal,
    });
    if ((await this.actors.findById(request.orgId, actorId)) === null) {
      throw new ActorNotFound(actorId);
    }
    return this.removeMember.execute({
      orgId: request.orgId,
      threadId: request.threadId,
      actorId,
      principal: request.principal,
    });
  }
}
