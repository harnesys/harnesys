import { Injectable } from '@harnesys/brix';
import { ThreadPlanStorePort } from '../../domain/threads/thread-plan-store.port.ts';

export interface DeleteThreadPlanRequest {
  orgId: string;
  threadId: string;
}

@Injectable()
export class DeleteThreadPlanUseCase {
  constructor(private readonly plans: ThreadPlanStorePort) {}

  async execute(request: DeleteThreadPlanRequest): Promise<void> {
    await this.plans.delete(request.orgId, request.threadId);
  }
}
