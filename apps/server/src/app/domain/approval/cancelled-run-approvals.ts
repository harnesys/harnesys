import type { SessionEvent } from 'harnesys';
import type { ApprovalRecord } from './approval.ts';
import { ApprovalStorePort } from './approval-store.port.ts';

export interface CancelledRunApprovalsDeps {
  approvals: ApprovalStorePort;
}

export function hasRunCancelledEvent(events: SessionEvent[]): boolean {
  return events.some((event) => event.type === 'run.cancelled');
}

export async function observeCancelledRun(
  deps: CancelledRunApprovalsDeps,
  orgId: string,
  runId: string,
  events: SessionEvent[],
): Promise<ApprovalRecord[]> {
  if (!hasRunCancelledEvent(events)) {
    return [];
  }
  try {
    return await deps.approvals.markRunCancelled(orgId, runId);
  } catch {
    // run cancel → inbox is best-effort
    return [];
  }
}
