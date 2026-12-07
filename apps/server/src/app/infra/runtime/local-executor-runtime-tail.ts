import type { McpServerInfo, SessionEvent } from 'harnesys';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import type { PersistenceProvider } from '../persistence/persistence-provider.ts';
import {
  listMcpServersOf,
  publishLiveEvents,
  streamLocalRun,
  waitingTimersOf,
} from './local-executor-live.ts';
import type { OrgRuntime } from './org-runtime.types.ts';
import { type OrgRuntimeCache, releaseRuntime, snapshotRuntime } from './org-runtime-cache.ts';

export abstract class LocalExecutorRuntimeTail extends LocalExecutorPort {
  protected abstract readonly runtimes: OrgRuntimeCache;
  protected abstract readonly persistence: PersistenceProvider;
  protected abstract ensure(orgId: string): Promise<OrgRuntime>;

  // A draining runtime still owns its in-flight runs. Control and read paths
  // must reach it instead of waiting for the drain, or cancel deadlocks behind
  // the very run it targets.
  protected async currentRuntime(orgId: string): Promise<OrgRuntime> {
    return (await snapshotRuntime(this.runtimes, orgId)) ?? this.ensure(orgId);
  }

  override publishLive = (
    orgId: string,
    threadId: string,
    runId: string,
    events: SessionEvent[],
  ): Promise<void> => publishLiveEvents(this.runtimes, orgId, threadId, runId, events);

  override stream = (
    orgId: string,
    runId: string,
    fromSeq?: number,
  ): Promise<AsyncIterable<SessionEvent>> =>
    streamLocalRun((id) => this.currentRuntime(id), orgId, runId, fromSeq);

  override countWaitingTimers = (orgId: string): Promise<number> =>
    waitingTimersOf(this.persistence, orgId);

  override listMcpServers = (orgId: string): Promise<McpServerInfo[]> =>
    listMcpServersOf(this.runtimes, (id) => this.ensure(id), orgId);

  override invalidateRuntime = (orgId: string): Promise<void> =>
    releaseRuntime(this.runtimes, orgId);
}
