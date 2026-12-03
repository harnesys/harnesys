import { Injectable } from '@harnesys/brix';
import type { ThreadArtifactsResponse } from '@harnesys/contracts';
import { extractRunArtifacts } from '@harnesys/studio-shared';
import type { Principal } from '../../domain/identity/principal.ts';
import { ThreadNotFoundException } from '../../domain/thread/thread.error.ts';
import { ThreadHistoryPagePort } from '../../domain/thread/thread-history-page.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { ThreadAccessService } from './thread-access.service.ts';

export interface ListRunArtifactsRequest {
  orgId: string;
  threadId: string;
  principal: Principal;
}

@Injectable()
export class ListRunArtifactsUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly history: ThreadHistoryPagePort,
    private readonly access: ThreadAccessService,
  ) {}

  async execute(request: ListRunArtifactsRequest): Promise<ThreadArtifactsResponse> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread) {
      throw new ThreadNotFoundException(request.threadId);
    }
    await this.access.assertRead(request.orgId, thread, request.principal);
    const events = await this.history.listToolEvents(request.orgId, request.threadId);
    return { items: extractRunArtifacts(events) };
  }
}
