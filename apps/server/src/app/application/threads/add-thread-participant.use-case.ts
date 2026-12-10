import { Injectable } from '@harnesys/brix';
import type { AddThreadParticipantBody, ThreadSummary } from '@harnesys/contracts';
import { ActorNotFound } from '../../domain/actor/actor.error.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { ThreadNotFoundException } from '../../domain/thread/thread.error.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { ActorDirectory } from '../actors/actor-directory.ts';
import { ThreadAccessService } from './thread-access.service.ts';
import { ThreadAudienceResolver } from './thread-audience.resolver.ts';
import { ThreadBroadcastNotifier } from './thread-broadcast.notifier.ts';
import { ThreadSummaryAssembler } from './thread-summary.assembler.ts';

export interface AddThreadParticipantRequest {
  orgId: string;
  threadId: string;
  body: AddThreadParticipantBody;
  principal?: Principal;
}

@Injectable()
export class AddThreadParticipantUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly members: ThreadMemberRepositoryPort,
    private readonly actorDirectory: ActorDirectory,
    private readonly assembler: ThreadSummaryAssembler,
    private readonly access: ThreadAccessService,
    private readonly audience: ThreadAudienceResolver,
    private readonly notifier: ThreadBroadcastNotifier,
  ) {}

  async execute(request: AddThreadParticipantRequest): Promise<ThreadSummary> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread) {
      throw new ThreadNotFoundException(request.threadId);
    }
    if (request.principal) {
      await this.access.assertManage(request.orgId, thread, request.principal);
    }
    const actor = await this.actorDirectory.ensureUserActor(request.orgId, request.body.userId);
    if (actor === null) {
      throw new ActorNotFound(request.body.userId);
    }
    await this.members.ensure({
      orgId: request.orgId,
      threadId: thread.id,
      actorId: actor.id,
      role: 'member',
      joinedAt: new Date().toISOString(),
    });
    this.audience.invalidate(request.orgId, thread.id);
    const summary = await this.assembler.execute({ orgId: request.orgId, thread });
    await this.notifier.publishSummary(request.orgId, summary);
    return summary;
  }
}
