import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { ListThreadMessageRatingsResponse, ThreadMessageRating } from '@harnesys/contracts';
import type { Principal } from '../../domain/identity/principal.ts';
import { ThreadNotFoundException } from '../../domain/thread/thread.error.ts';
import { isHiddenNonWorkflowThreadKind } from '../../domain/thread/thread.ts';
import type { ThreadMessageRatingRecord } from '../../domain/thread/thread-message-rating.ts';
import { ThreadMessageRatingRepositoryPort } from '../../domain/thread/thread-message-rating-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { ThreadAccessService } from './thread-access.service.ts';

export interface ListThreadMessageRatingsRequest {
  orgId: string;
  threadId: string;
  principal: Principal;
}

function toPublicRating(record: ThreadMessageRatingRecord): ThreadMessageRating {
  return {
    threadSeq: record.threadSeq,
    value: record.value,
    updatedAt: record.updatedAt,
  };
}

@Injectable()
export class ListThreadMessageRatingsUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly ratings: ThreadMessageRatingRepositoryPort,
    private readonly access: ThreadAccessService,
  ) {}

  async execute(
    request: ListThreadMessageRatingsRequest,
  ): Promise<ListThreadMessageRatingsResponse> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread || isHiddenNonWorkflowThreadKind(thread.kind)) {
      throw new ThreadNotFoundException(request.threadId);
    }
    const context = await this.access.assertRead(request.orgId, thread, request.principal);
    if (context.actor === undefined) {
      throw new ForbiddenException('a person actor is required to read message ratings');
    }
    const rows = await this.ratings.listByActor(request.orgId, thread.id, context.actor.id);
    return { items: rows.map(toPublicRating) };
  }
}
