import { Injectable } from '@harnesys/brix';
import type { SessionEvent } from 'harnesys';
import type { Principal } from '../../domain/identity/principal.ts';
import { ThreadNotFoundException } from '../../domain/thread/thread.error.ts';
import { isHiddenNonWorkflowThreadKind } from '../../domain/thread/thread.ts';
import { ThreadHistoryPagePort } from '../../domain/thread/thread-history-page.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { ThreadAccessService } from './thread-access.service.ts';

export interface GetThreadEventRequest {
  orgId: string;
  threadId: string;
  threadSeq: number;
  principal: Principal;
}

export interface GetThreadEventResponse {
  event: SessionEvent;
}

@Injectable()
export class GetThreadEventUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly history: ThreadHistoryPagePort,
    private readonly access: ThreadAccessService,
  ) {}

  async execute(request: GetThreadEventRequest): Promise<GetThreadEventResponse> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread || isHiddenNonWorkflowThreadKind(thread.kind)) {
      throw new ThreadNotFoundException(request.threadId);
    }
    await this.access.assertRead(request.orgId, thread, request.principal);
    const slice = await this.history.syncSlice(
      request.orgId,
      request.threadId,
      request.threadSeq - 1,
      1,
    );
    const event = slice.rows.find((row) => row.threadSeq === request.threadSeq);
    if (!event) {
      throw new ThreadNotFoundException(request.threadId);
    }
    return { event };
  }
}
