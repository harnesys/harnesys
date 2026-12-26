import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { Principal } from '../../domain/identity/principal.ts';
import {
  ThreadNotFoundException,
  ThreadValidationException,
} from '../../domain/thread/thread.error.ts';
import { isHiddenNonWorkflowThreadKind } from '../../domain/thread/thread.ts';
import { ThreadMessageRatingRepositoryPort } from '../../domain/thread/thread-message-rating-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { ThreadAccessService } from './thread-access.service.ts';

export interface DeleteThreadMessageRatingRequest {
  orgId: string;
  threadId: string;
  threadSeq: number;
  principal: Principal;
}

@Injectable()
export class DeleteThreadMessageRatingUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly ratings: ThreadMessageRatingRepositoryPort,
    private readonly access: ThreadAccessService,
  ) {}

  async execute(request: DeleteThreadMessageRatingRequest): Promise<void> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread || isHiddenNonWorkflowThreadKind(thread.kind)) {
      throw new ThreadNotFoundException(request.threadId);
    }
    const context = await this.access.assertWrite(request.orgId, thread, request.principal);
    if (context.actor === undefined) {
      throw new ForbiddenException('a person actor is required to rate messages');
    }
    if (!Number.isInteger(request.threadSeq) || request.threadSeq < 1) {
      throw new ThreadValidationException('threadSeq must be a positive integer');
    }
    await this.ratings.delete(request.orgId, thread.id, request.threadSeq, context.actor.id);
  }
}
