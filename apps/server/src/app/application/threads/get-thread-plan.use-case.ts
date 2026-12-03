import { Injectable } from '@harnesys/brix';
import type { ThreadPlanRecord } from '@harnesys/studio-shared';
import type { Principal } from '../../domain/identity/principal.ts';
import { ThreadNotFoundException } from '../../domain/thread/thread.error.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { ThreadPlanStorePort } from '../../domain/threads/thread-plan-store.port.ts';
import { ThreadAccessService } from './thread-access.service.ts';
import { snapshotOfRow } from './thread-plan.helpers.ts';

export interface GetThreadPlanRequest {
  orgId: string;
  threadId: string;
  principal: Principal;
}

@Injectable()
export class GetThreadPlanUseCase {
  constructor(
    private readonly plans: ThreadPlanStorePort,
    private readonly threads: ThreadRepositoryPort,
    private readonly access: ThreadAccessService,
  ) {}

  async execute(request: GetThreadPlanRequest): Promise<ThreadPlanRecord | null> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread) {
      throw new ThreadNotFoundException(request.threadId);
    }
    await this.access.assertRead(request.orgId, thread, request.principal);
    const row = await this.plans.get(request.orgId, request.threadId);
    return row === null ? null : snapshotOfRow(row);
  }
}
