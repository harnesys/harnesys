import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { ThreadPublic } from '@harnesys/contracts';
import type { Principal } from '../../domain/identity/principal.ts';
import { ThreadNotFoundException } from '../../domain/thread/thread.error.ts';
import { ThreadReadStateRepositoryPort } from '../../domain/thread/thread-read-state-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { ThreadAccessService } from './thread-access.service.ts';
import { ThreadSummaryAssembler } from './thread-summary.assembler.ts';

export interface MarkThreadReadRequest {
  orgId: string;
  threadId: string;
  principal: Principal;
}

@Injectable()
export class MarkThreadReadUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly readStates: ThreadReadStateRepositoryPort,
    private readonly access: ThreadAccessService,
    private readonly assembler: ThreadSummaryAssembler,
  ) {}

  async execute(request: MarkThreadReadRequest): Promise<ThreadPublic> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread) {
      throw new ThreadNotFoundException(request.threadId);
    }
    const context = await this.access.assertRead(request.orgId, thread, request.principal);
    if (context.actor === undefined) {
      throw new ForbiddenException('a person actor is required to track read state');
    }
    await this.readStates.markRead(
      request.orgId,
      thread.id,
      context.actor.id,
      new Date().toISOString(),
    );
    const summary = await this.assembler.execute({
      orgId: request.orgId,
      thread,
      actorId: context.actor.id,
    });
    return { ...summary, events: [], inheritedEventCount: 0 };
  }
}
