import type { RunEngine, RunLifecycleStore } from 'harnesys';
import type { TerminalSessionsPort } from '../../domain/terminal/terminal-session.port.ts';
import type { ThreadWorkState } from '../../domain/thread/local-executor.port.ts';
import { listQueuedThreadMessages } from '../org-sqlite/thread-message-queue.store.ts';
import type { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgRuntimeDeps } from './org-runtime.types.ts';
import type { PendingThreadReports } from './pending-thread-reports.ts';

export interface ThreadWorkStateDeps {
  orgId: string;
  lifecycle: Pick<RunLifecycleStore, 'activeByThread'>;
  engine: Pick<RunEngine, 'backgroundListByThread'>;
  terminalSessions?: TerminalSessionsPort | undefined;
  persistence: PersistenceProvider;
  pendingReports: PendingThreadReports;
}

export function threadWorkStateFor(
  deps: OrgRuntimeDeps,
  lifecycle: Pick<RunLifecycleStore, 'activeByThread'>,
  engine: Pick<RunEngine, 'backgroundListByThread'>,
  pendingReports: PendingThreadReports,
): (threadId: string) => Promise<ThreadWorkState> {
  return createThreadWorkStateReader({
    orgId: deps.orgId,
    lifecycle,
    engine,
    terminalSessions: deps.terminalSessions,
    persistence: deps.persistence,
    pendingReports,
  });
}

export function createThreadWorkStateReader(
  deps: ThreadWorkStateDeps,
): (threadId: string) => Promise<ThreadWorkState> {
  return async (threadId) => {
    const active = await deps.lifecycle.activeByThread(threadId);
    const runningSubagents = deps.engine
      .backgroundListByThread(threadId)
      .filter((handle) => handle.status === 'running').length;
    const jobs = deps.terminalSessions?.jobRegistry().list({ orgId: deps.orgId }) ?? [];
    const runningBackgroundJobs = jobs.filter(
      (job) => job.threadId === threadId && job.status === 'running' && job.notifyOnExit === true,
    ).length;
    const queuedMessages = (await listQueuedThreadMessages(deps.persistence, deps.orgId, threadId))
      .length;
    return {
      activeRunId: active?.runId ?? null,
      runningSubagents,
      runningBackgroundJobs,
      queuedMessages,
      pendingReports: deps.pendingReports.count(threadId),
    };
  };
}
