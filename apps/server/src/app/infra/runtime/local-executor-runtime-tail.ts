import type { McpServerInfo, SessionEvent, TruncateThreadResult } from 'harnesys';
import {
  type DelegatedApprovalResumeInput,
  LocalExecutorPort,
  type QueuedThreadMessage,
} from '../../domain/thread/local-executor.port.ts';
import type {
  WorkflowToolCallOutcome,
  WorkflowToolCallRequest,
} from '../../domain/workflow/run/workflow-integration.port.ts';
import type { PersistenceProvider } from '../persistence/persistence-provider.ts';
import {
  listMcpServersOf,
  publishLiveEvents,
  streamLocalRun,
  waitingTimersOf,
} from './local-executor-live.ts';
import type { OrgRuntime } from './org-runtime.types.ts';
import {
  drainRuntimes,
  type OrgRuntimeCache,
  releaseRuntime,
  snapshotRuntime,
} from './org-runtime-cache.ts';

export abstract class LocalExecutorRuntimeTail extends LocalExecutorPort {
  protected abstract readonly runtimes: OrgRuntimeCache;
  protected abstract readonly persistence: PersistenceProvider;
  protected abstract ensure(orgId: string): Promise<OrgRuntime>;
  private tearingDown = false;

  protected disposeRuntimes(): Promise<void> {
    this.tearingDown = true;
    return drainRuntimes(this.runtimes);
  }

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
    releaseRuntime(this.runtimes, orgId, {
      onDrained: () => {
        if (this.tearingDown) {
          return;
        }
        void this.ensure(orgId).catch(() => undefined);
      },
    });

  override listThreadQueue = (
    orgId: string,
    threadId: string,
    limit?: number,
  ): Promise<QueuedThreadMessage[]> =>
    this.ensure(orgId).then((runtime) => runtime.listThreadQueue(threadId, limit));

  override undoThreadCompact = (orgId: string, threadId: string): Promise<SessionEvent> =>
    this.ensure(orgId).then((runtime) => runtime.undoThreadCompact(threadId));

  override truncateThreadFrom = (
    orgId: string,
    threadId: string,
    threadSeq: number,
  ): Promise<TruncateThreadResult> =>
    this.ensure(orgId).then((runtime) => runtime.truncateThread(threadId, threadSeq));

  override removeThreadEvent = (
    orgId: string,
    threadId: string,
    threadSeq: number,
  ): Promise<SessionEvent> =>
    this.ensure(orgId).then((runtime) => runtime.removeThreadEvent(threadId, threadSeq));

  override invokeTool = async (input: WorkflowToolCallRequest): Promise<WorkflowToolCallOutcome> =>
    (await this.ensure(input.orgId)).invokeTool(input);

  override tickWaitTimers = async (orgId: string): Promise<number> =>
    (await this.ensure(orgId)).tickWaitTimers();

  override wakeRuns = async (orgId: string, wakeKey: string, agentId?: string): Promise<number> =>
    (await this.ensure(orgId)).wakeRuns(wakeKey, agentId);

  override resumeDelegatedApproval = async (
    input: DelegatedApprovalResumeInput,
  ): Promise<boolean> => {
    const runtime = await this.currentRuntime(input.orgId);
    return (
      runtime.delegatedApprovals?.resolve(input.runId, input.interruptId, input.plan, input.note) ??
      false
    );
  };
}
