import type { RunEventStore, RunLifecycleStore } from 'harnesys';
import { createAwaitSignalCheck } from './await-signal-resolvers.ts';
import type { OrgRuntimeDeps } from './org-runtime.types.ts';
import type { RunStoreSession } from './run-append-context.ts';
import { countWaitingRuns, createWaitTicker, type OrgWaitTicker } from './wait-ticker.ts';

export function createOrgWaitTicker(
  deps: OrgRuntimeDeps,
  session: RunStoreSession,
  lifecycle: RunLifecycleStore,
  events: RunEventStore,
  kick: () => void,
): OrgWaitTicker {
  return createWaitTicker({
    lifecycle,
    events,
    kick,
    isAwaitSettled: createAwaitSignalCheck(deps.orgId, {
      issueExecutions: deps.issueExecutions,
      signals: deps.signals?.store,
    }),
    countWaitingTimers: () => countWaitingRuns(session.kysely, deps.orgId),
    releaseGate: () => deps.waitGate?.release(deps.orgId),
  });
}
