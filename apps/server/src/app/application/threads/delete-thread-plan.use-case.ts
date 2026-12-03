import { Injectable } from '@harnesys/brix';
import type { Principal } from '../../domain/identity/principal.ts';
import { ThreadNotFoundException } from '../../domain/thread/thread.error.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { ThreadPlanStorePort } from '../../domain/threads/thread-plan-store.port.ts';
import { ThreadAccessService } from './thread-access.service.ts';

export interface DeleteThreadPlanRequest {
  orgId: string;
  threadId: string;
  principal: Principal;
}

@Injectable()
export class DeleteThreadPlanUseCase {
  constructor(
    private readonly plans: ThreadPlanStorePort,
    private readonly threads: ThreadRepositoryPort,
    private readonly access: ThreadAccessService,
  ) {}

  async execute(request: DeleteThreadPlanRequest): Promise<void> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread) {
      throw new ThreadNotFoundException(request.threadId);
    }
    await this.access.assertWrite(request.orgId, thread, request.principal);
    await this.plans.delete(request.orgId, request.threadId);
  }
}
