import type { SessionEvent } from 'harnesys';
import { ApprovalEventsPort } from '../../domain/approval/approval-events.port.ts';
import { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import {
  approvalRequestForPark,
  type ObservedPark,
  observedParks,
  type ParkFileRuntime,
} from '../../domain/approval/park-observer.ts';
import type { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { runAgentIdOf, runStatusOf } from './run-row-queries.ts';

export async function requestApprovalForPark(input: {
  orgId: string;
  approvals: ApprovalStorePort;
  approvalEvents?: ApprovalEventsPort;
  park: ObservedPark;
  runAgentId?: string;
  fileRuntime?: ParkFileRuntime;
}): Promise<void> {
  const request = approvalRequestForPark(input.park, input.runAgentId, input.fileRuntime);
  const { id } = await input.approvals.request(input.orgId, request);
  const row = await input.approvals.get(input.orgId, id);
  if (row) {
    input.approvalEvents?.emit(input.orgId, { type: 'requested', approval: row });
  }
}

export async function requestRunParkApprovals(input: {
  orgId: string;
  provider: PersistenceProvider;
  approvals: ApprovalStorePort;
  approvalEvents?: ApprovalEventsPort;
  runId: string;
  threadId: string;
  events: SessionEvent[];
  fileRuntime?: (threadId: string) => ParkFileRuntime | undefined;
  onError?: (error: unknown, park: ObservedPark) => void;
}): Promise<void> {
  for (const park of observedParks(input.threadId, input.runId, input.events)) {
    if ((await runStatusOf(input.provider, input.orgId, input.runId)) !== 'needs_input') {
      continue;
    }
    try {
      const runtime = input.fileRuntime?.(input.threadId);
      const runAgentId = await runAgentIdOf(input.provider, input.orgId, input.runId);
      await requestApprovalForPark({
        orgId: input.orgId,
        approvals: input.approvals,
        approvalEvents: input.approvalEvents,
        park,
        ...(runAgentId === undefined ? {} : { runAgentId }),
        ...(runtime === undefined ? {} : { fileRuntime: runtime }),
      });
    } catch (error) {
      input.onError?.(error, park);
    }
  }
}
