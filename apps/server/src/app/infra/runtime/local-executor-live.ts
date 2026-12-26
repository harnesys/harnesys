import type { SessionEvent } from 'harnesys';
import type { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { streamRunEvents } from './local-executor-stream.ts';
import type { OrgRuntime } from './org-runtime.types.ts';
import { type OrgRuntimeCache, readyRuntimeOf } from './org-runtime-cache.ts';
import { countWaitingTimersOf } from './waiting-timers.count.ts';

export async function publishLiveEvents(
  cache: OrgRuntimeCache,
  orgId: string,
  threadId: string,
  runId: string,
  events: SessionEvent[],
): Promise<void> {
  readyRuntimeOf(cache, orgId)?.feed.publish(threadId, runId, events);
}

export function streamLocalRun(
  ensure: (orgId: string) => Promise<OrgRuntime>,
  orgId: string,
  runId: string,
  fromSeq?: number,
): Promise<AsyncIterable<SessionEvent>> {
  return streamRunEvents(ensure, orgId, runId, fromSeq);
}

export function waitingTimersOf(persistence: PersistenceProvider, orgId: string): Promise<number> {
  return countWaitingTimersOf(persistence, orgId);
}
