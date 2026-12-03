import type { Logger } from '@harnesys/brix';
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
  logger?: Logger;
}): Promise<void> {
  if (input.runAgentId === undefined) {
    input.logger?.debug(
      { orgId: input.orgId, runId: input.park.runId, threadId: input.park.threadId },
      'plugin run has no agent; inbox approval skipped',
    );
    return;
  }
  const request = approvalRequestForPark(input.park, input.runAgentId, input.fileRuntime);
  const existing = await input.approvals.getByRunInterrupt(
    input.orgId,
    request.runId,
    request.interruptId,
  );
  if (existing !== null) {
    return;
  }
  const { id } = await input.approvals.request(input.orgId, request);
  const row = await input.approvals.get(input.orgId, id);
  if (row !== null && row.status === 'pending') {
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
  logger?: Logger;
}): Promise<void> {
  for (const park of observedParks(input.threadId, input.runId, input.events)) {
    try {
      if ((await runStatusOf(input.provider, input.orgId, input.runId)) !== 'needs_input') {
        continue;
      }
      const runtime = input.fileRuntime?.(input.threadId);
      const runAgentId = await runAgentIdOf(input.provider, input.orgId, input.runId);
      await requestApprovalForPark({
        orgId: input.orgId,
        approvals: input.approvals,
        approvalEvents: input.approvalEvents,
        park,
        ...(runAgentId === undefined ? {} : { runAgentId }),
        ...(runtime === undefined ? {} : { fileRuntime: runtime }),
        ...(input.logger === undefined ? {} : { logger: input.logger }),
      });
    } catch (error) {
      input.onError?.(error, park);
    }
  }
}
