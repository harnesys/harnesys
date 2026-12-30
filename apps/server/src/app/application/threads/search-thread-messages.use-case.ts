import { Injectable } from '@harnesys/brix';
import type { ThreadSearchResponse } from '@harnesys/contracts';
import { snippetText } from 'harnesys';
import type { Principal } from '../../domain/identity/principal.ts';
import { ThreadNotFoundException } from '../../domain/thread/thread.error.ts';
import { WORKFLOW_THREAD_KIND } from '../../domain/thread/thread.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { ThreadSearchPort } from '../../domain/thread/thread-search.port.ts';
import { ThreadAccessService } from './thread-access.service.ts';

export interface SearchThreadMessagesRequest {
  orgId: string;
  threadId: string;
  query: string;
  limit?: number;
  principal: Principal;
}

@Injectable()
export class SearchThreadMessagesUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly search: ThreadSearchPort,
    private readonly access: ThreadAccessService,
  ) {}

  async execute(request: SearchThreadMessagesRequest): Promise<ThreadSearchResponse> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread || thread.kind === WORKFLOW_THREAD_KIND) {
      throw new ThreadNotFoundException(request.threadId);
    }
    await this.access.assertRead(request.orgId, thread, request.principal);
    const result = await this.search.search({
      orgId: request.orgId,
      threadId: request.threadId,
      query: request.query,
      ...(request.limit === undefined ? {} : { limit: request.limit }),
      conversationalOnly: true,
    });
    return {
      hits: result.hits.map((hit) => ({
        threadId: hit.threadId,
        threadSeq: hit.threadSeq,
        role: hit.role,
        ...(hit.author === undefined ? {} : { author: hit.author }),
        text: snippetText(hit.text, request.query),
      })),
      hasMore: result.hasMore,
    };
  }
}
