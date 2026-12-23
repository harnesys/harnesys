import type { Logger } from '@harnesys/brix';
import type { SessionEvent } from 'harnesys';
import type { ApprovalRequester } from '../../application/approvals/approval-request.service.ts';
import {
  approvalRequestForPark,
  type ObservedPark,
  observedParks,
  type ParkFileRuntime,
} from '../../domain/approval/park-observer.ts';
import type { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { runAgentIdOf, runStatusOf, threadKindOf } from './run-row-queries.ts';

export async function requestApprovalForPark(input: {
  orgId: string;
  provider?: PersistenceProvider;
  requests: ApprovalRequester;
  park: ObservedPark;
  runAgentId?: string;
  fileRuntime?: ParkFileRuntime;
  logger?: Logger;
}): Promise<void> {
  if (
    input.provider !== undefined &&
    (await threadKindOf(input.provider, input.orgId, input.park.threadId)) === 'workflow'
  ) {
    return;
  }
  if (input.runAgentId === undefined) {
    input.logger?.debug(
      { orgId: input.orgId, runId: input.park.runId, threadId: input.park.threadId },
      'plugin run has no agent; inbox approval skipped',
    );
    return;
  }
  const request = approvalRequestForPark(input.park, input.runAgentId, input.fileRuntime);
  await input.requests.request(input.orgId, request);
}

export async function requestRunParkApprovals(input: {
  orgId: string;
  provider: PersistenceProvider;
  requests: ApprovalRequester;
  runId: string;
  threadId: string;
  events: SessionEvent[];
  fileRuntime?: (threadId: string) => ParkFileRuntime | undefined;
  onError?: (error: unknown, park: ObservedPark) => void;
  logger?: Logger;
}): Promise<void> {
  if ((await threadKindOf(input.provider, input.orgId, input.threadId)) === 'workflow') {
    return;
  }
  for (const park of observedParks(input.threadId, input.runId, input.events)) {
    try {
      if ((await runStatusOf(input.provider, input.orgId, input.runId)) !== 'needs_input') {
        continue;
      }
      const runtime = input.fileRuntime?.(input.threadId);
      const runAgentId = await runAgentIdOf(input.provider, input.orgId, input.runId);
      await requestApprovalForPark({
        orgId: input.orgId,
        provider: input.provider,
        requests: input.requests,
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
