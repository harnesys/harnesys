import { Injectable } from '@harnesys/brix';
import type { ThreadPlanRecord } from '@harnesys/studio-shared';
import { ThreadPlanStorePort } from '../../domain/threads/thread-plan-store.port.ts';
import { snapshotOfRow } from './thread-plan.helpers.ts';

export interface GetThreadPlanRequest {
  orgId: string;
  threadId: string;
}

@Injectable()
export class GetThreadPlanUseCase {
  constructor(private readonly plans: ThreadPlanStorePort) {}

  async execute(request: GetThreadPlanRequest): Promise<ThreadPlanRecord | null> {
    const row = await this.plans.get(request.orgId, request.threadId);
    return row === null ? null : snapshotOfRow(row);
  }
}
