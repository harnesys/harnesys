import { Injectable } from '@harnesys/brix';
import type { ThreadSummary, UpdateThreadVisibilityBody } from '@harnesys/contracts';
import type { Principal } from '../../domain/identity/principal.ts';
import { ThreadKindImmutable, ThreadNotFoundException } from '../../domain/thread/thread.error.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { ThreadAccessService } from './thread-access.service.ts';
import { ThreadAudienceResolver } from './thread-audience.resolver.ts';
import { ThreadBroadcastNotifier } from './thread-broadcast.notifier.ts';
import { ThreadSummaryAssembler } from './thread-summary.assembler.ts';

export interface UpdateThreadVisibilityRequest {
  orgId: string;
  threadId: string;
  principal: Principal;
  body: UpdateThreadVisibilityBody;
}

@Injectable()
export class UpdateThreadVisibilityUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly access: ThreadAccessService,
    private readonly assembler: ThreadSummaryAssembler,
    private readonly audience: ThreadAudienceResolver,
    private readonly notifier: ThreadBroadcastNotifier,
  ) {}

  async execute(request: UpdateThreadVisibilityRequest): Promise<ThreadSummary> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread) {
      throw new ThreadNotFoundException(request.threadId);
    }
    const context = await this.access.assertManage(request.orgId, thread, request.principal);
    if (thread.kind === 'direct' || thread.kind === 'issue') {
      throw new ThreadKindImmutable(
        `${thread.kind} threads cannot change visibility; create a new thread instead`,
      );
    }
    const previousAudience = await this.audience.resolve(request.orgId, thread.id);
    const updated = await this.threads.patch(request.orgId, thread.id, {
      visibility: request.body.visibility,
    });
    this.audience.invalidate(request.orgId, thread.id);
    const summary = await this.assembler.execute({
      orgId: request.orgId,
      thread: updated,
      ...(context.actor === undefined ? {} : { actorId: context.actor.id }),
    });
    if (previousAudience?.kind === 'org' && updated.visibility === 'members') {
      this.notifier.publishRemoved(request.orgId, thread.id, previousAudience);
    }
    await this.notifier.publishSummary(request.orgId, summary);
    return summary;
  }
}
