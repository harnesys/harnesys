import type { ThreadPlanRow } from './thread-plan-row.ts';

export abstract class ThreadPlanStorePort {
  abstract get(orgId: string, threadId: string): Promise<ThreadPlanRow | null>;
  abstract upsert(
    orgId: string,
    threadId: string,
    snapshotJson: string,
    now: string,
  ): Promise<ThreadPlanRow>;
  abstract updateSnapshot(
    orgId: string,
    threadId: string,
    snapshotJson: string,
    now: string,
  ): Promise<ThreadPlanRow | null>;
  abstract delete(orgId: string, threadId: string): Promise<boolean>;
}
