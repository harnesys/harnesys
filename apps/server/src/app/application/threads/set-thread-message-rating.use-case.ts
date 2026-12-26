import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { ThreadMessageRating, ThreadMessageRatingValue } from '@harnesys/contracts';
import type { Principal } from '../../domain/identity/principal.ts';
import {
  ThreadNotFoundException,
  ThreadValidationException,
} from '../../domain/thread/thread.error.ts';
import { isHiddenNonWorkflowThreadKind } from '../../domain/thread/thread.ts';
import { ThreadMessageRatingRepositoryPort } from '../../domain/thread/thread-message-rating-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { ThreadAccessService } from './thread-access.service.ts';

export interface SetThreadMessageRatingRequest {
  orgId: string;
  threadId: string;
  threadSeq: number;
  value: ThreadMessageRatingValue;
  principal: Principal;
}

@Injectable()
export class SetThreadMessageRatingUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly ratings: ThreadMessageRatingRepositoryPort,
    private readonly access: ThreadAccessService,
  ) {}

  async execute(request: SetThreadMessageRatingRequest): Promise<ThreadMessageRating> {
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
    const eventType = await this.ratings.findEventType(request.orgId, thread.id, request.threadSeq);
    if (eventType === null) {
      throw new ThreadValidationException(`message not found: threadSeq=${request.threadSeq}`);
    }
    if (eventType === 'user') {
      throw new ThreadValidationException('only agent messages can be rated');
    }
    const record = await this.ratings.upsert({
      orgId: request.orgId,
      threadId: thread.id,
      threadSeq: request.threadSeq,
      actorId: context.actor.id,
      value: request.value,
      at: new Date().toISOString(),
    });
    return {
      threadSeq: record.threadSeq,
      value: record.value,
      updatedAt: record.updatedAt,
    };
  }
}
