import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { ThreadSummary, UpdateThreadReadStateBody } from '@harnesys/contracts';
import type { Principal } from '../../domain/identity/principal.ts';
import { ThreadNotFoundException } from '../../domain/thread/thread.error.ts';
import { ThreadReadStateRepositoryPort } from '../../domain/thread/thread-read-state-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { ThreadAccessService } from './thread-access.service.ts';
import { ThreadSummaryAssembler } from './thread-summary.assembler.ts';

export interface UpdateThreadReadStateRequest {
  orgId: string;
  threadId: string;
  principal: Principal;
  body: UpdateThreadReadStateBody;
}

@Injectable()
export class UpdateThreadReadStateUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly readStates: ThreadReadStateRepositoryPort,
    private readonly access: ThreadAccessService,
    private readonly assembler: ThreadSummaryAssembler,
  ) {}

  async execute(request: UpdateThreadReadStateRequest): Promise<ThreadSummary> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread) {
      throw new ThreadNotFoundException(request.threadId);
    }
    const context = await this.access.assertRead(request.orgId, thread, request.principal);
    if (context.actor === undefined) {
      throw new ForbiddenException('a person actor is required to track read state');
    }
    const now = new Date().toISOString();
    if (request.body.muted !== undefined) {
      await this.readStates.setMuted(
        request.orgId,
        thread.id,
        context.actor.id,
        request.body.muted ? now : null,
      );
    }
    if (request.body.read === true) {
      await this.readStates.markRead(request.orgId, thread.id, context.actor.id, now);
    }
    return this.assembler.execute({
      orgId: request.orgId,
      thread,
      actorId: context.actor.id,
    });
  }
}
