import type { Logger } from '@harnesys/brix';
import type { ThreadQueueDrainResult } from '../../domain/thread/local-executor.port.ts';
import type { OrgStoreScope } from './org-runtime.types.ts';
import {
  type BackgroundSpawnFailure,
  createBackgroundReportFn,
} from './org-runtime-run-control.ts';
import type { PendingThreadReports } from './pending-thread-reports.ts';

export interface TrackedBackgroundReportDeps extends OrgStoreScope {
  pendingReports: PendingThreadReports;
  drain: () => (threadId: string) => Promise<ThreadQueueDrainResult>;
  kick: () => void;
  onSpawnFailed?: (failure: BackgroundSpawnFailure) => void;
  logger?: Logger;
}

export function createTrackedBackgroundReportFn(
  deps: TrackedBackgroundReportDeps,
): ReturnType<typeof createBackgroundReportFn> {
  const report = createBackgroundReportFn({
    transactions: deps.transactions,
    persistence: deps.persistence,
    orgId: deps.orgId,
    onQueued: async (threadId) => {
      const result = await deps.drain()(threadId);
      if (result.status === 'busy') {
        deps.kick();
      }
    },
    ...(deps.onSpawnFailed === undefined ? {} : { onSpawnFailed: deps.onSpawnFailed }),
    ...(deps.logger === undefined ? {} : { logger: deps.logger }),
  });
  return (input) => {
    const pending = report(input);
    deps.pendingReports.track(input.threadId, pending);
    return pending;
  };
}
