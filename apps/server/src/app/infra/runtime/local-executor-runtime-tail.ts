import type { CancelRunResponse, RetryRunResponse } from '@harnesys/contracts';
import type {
  McpServerInfo,
  RunEventStore,
  RunLifecycleStore,
  SessionEvent,
  TruncateThreadResult,
} from 'harnesys';
import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type { TerminalSessionsPort } from '../../domain/terminal/terminal-session.port.ts';
import {
  type DelegatedApprovalResumeInput,
  type EnqueueLocalThreadMessageInput,
  type EnqueueLocalThreadMessageResult,
  LocalExecutorPort,
  type LocalToolScope,
  type LocalToolScopeInput,
  type QueuedThreadMessage,
  type ThreadQueueDrainResult,
  type ThreadWorkState,
} from '../../domain/thread/local-executor.port.ts';
import { RunNotFoundException } from '../../domain/thread/thread.error.ts';
import type {
  WorkflowToolCallOutcome,
  WorkflowToolCallRequest,
} from '../../domain/workflow/run/workflow-integration.port.ts';
import {
  enqueueThreadMessage as enqueueThreadMessageStore,
  listQueuedThreadMessages,
} from '../org-sqlite/thread-message-queue.store.ts';
import type { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { CapabilityHosts } from './capabilities/capability-hosts.ts';
import {
  createDetachedRunStores,
  type DetachedRunObserverAccessors,
} from './detached-run-stores.ts';
import { publishLiveEvents, streamLocalRun, waitingTimersOf } from './local-executor-live.ts';
import type { OrgRuntime } from './org-runtime.types.ts';
import { drainRuntimes, type OrgRuntimeCache, readyRuntimeOf } from './org-runtime-cache.ts';
import { cancelThreadRun, detachedRunControlDeps, retryThreadRun } from './org-runtime-runs.ts';

interface ControlStores {
  lifecycle: RunLifecycleStore;
  events: RunEventStore;
}

export abstract class LocalExecutorRuntimeTail extends LocalExecutorPort {
  protected abstract readonly runtimes: OrgRuntimeCache;
  protected abstract readonly persistence: PersistenceProvider;
  protected abstract readonly transactions: OrgTransactionPort;
  protected abstract readonly capabilities: CapabilityHosts;
  protected abstract readonly terminalSessions: TerminalSessionsPort | undefined;
  protected abstract ensure(orgId: string): Promise<OrgRuntime>;
  protected abstract detachedRunObservers(): DetachedRunObserverAccessors;
  private readonly controlStores = new Map<string, Promise<ControlStores>>();

  protected disposeRuntimes(): Promise<void> {
    return drainRuntimes(this.runtimes).finally(async () => {
      await this.capabilities.closeAll();
      this.controlStores.clear();
    });
  }

  protected clearOrgControlStores(orgId: string): void {
    this.controlStores.delete(orgId);
  }

  protected readyRuntime(orgId: string): OrgRuntime | undefined {
    return readyRuntimeOf(this.runtimes, orgId);
  }

  protected async currentRuntime(orgId: string): Promise<OrgRuntime> {
    return this.readyRuntime(orgId) ?? this.ensure(orgId);
  }

  protected async lifecycleOf(orgId: string): Promise<RunLifecycleStore> {
    const runtime = this.readyRuntime(orgId);
    if (runtime !== undefined) {
      return runtime.lifecycle;
    }
    return (await this.controlStoresOf(orgId)).lifecycle;
  }

  protected async eventsOf(orgId: string): Promise<RunEventStore> {
    const runtime = this.readyRuntime(orgId);
    if (runtime !== undefined) {
      return runtime.events;
    }
    return (await this.controlStoresOf(orgId)).events;
  }

  private async controlStoresOf(orgId: string): Promise<ControlStores> {
    const cached = this.controlStores.get(orgId);
    if (cached !== undefined) {
      return cached;
    }
    const pending = this.openControlStores(orgId);
    this.controlStores.set(orgId, pending);
    pending.catch(() => {
      if (this.controlStores.get(orgId) === pending) {
        this.controlStores.delete(orgId);
      }
    });
    return pending;
  }

  private openControlStores(orgId: string): Promise<ControlStores> {
    return createDetachedRunStores({
      orgId,
      persistence: this.persistence,
      transactions: this.transactions,
      ...this.detachedRunObservers(),
    });
  }

  override lifecycle = (orgId: string): Promise<RunLifecycleStore> => this.lifecycleOf(orgId);

  override events = (orgId: string): Promise<RunEventStore> => this.eventsOf(orgId);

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
    streamLocalRun((id) => this.ensure(id), orgId, runId, fromSeq);

  override countWaitingTimers = (orgId: string): Promise<number> =>
    waitingTimersOf(this.persistence, orgId);

  override listMcpServers = (orgId: string): Promise<McpServerInfo[]> =>
    this.capabilities.listMcp(orgId);

  override listThreadQueue = async (
    orgId: string,
    threadId: string,
    limit?: number,
  ): Promise<QueuedThreadMessage[]> => {
    const queued = await listQueuedThreadMessages(this.persistence, orgId, threadId);
    return queued.slice(0, limit);
  };

  protected kickRuntimeWhenReady(orgId: string): void {
    void this.ensure(orgId)
      .then((runtime) => runtime.kick?.())
      .catch(() => undefined);
  }

  protected drainRuntimeWhenReady(orgId: string, threadId: string): void {
    void this.ensure(orgId)
      .then(async (runtime) => {
        await runtime.drainMessageQueue(threadId);
        runtime.kick?.();
      })
      .catch(() => undefined);
  }

  override enqueueThreadMessage = async (
    orgId: string,
    input: EnqueueLocalThreadMessageInput,
  ): Promise<EnqueueLocalThreadMessageResult> => {
    const runtime = this.readyRuntime(orgId);
    if (runtime !== undefined) {
      return runtime.enqueueMessage(input);
    }
    const result = await enqueueThreadMessageStore(
      this.transactions,
      this.persistence,
      orgId,
      input,
    );
    this.drainRuntimeWhenReady(orgId, input.threadId);
    return result;
  };

  override drainMessageQueue = async (
    orgId: string,
    threadId: string,
  ): Promise<ThreadQueueDrainResult> => {
    const runtime = this.readyRuntime(orgId);
    if (runtime !== undefined) {
      return runtime.drainMessageQueue(threadId);
    }
    const queued = await listQueuedThreadMessages(this.persistence, orgId, threadId);
    if (queued.length === 0) {
      return { status: 'empty' };
    }
    this.drainRuntimeWhenReady(orgId, threadId);
    return { status: 'busy' };
  };

  override threadWorkState = async (orgId: string, threadId: string): Promise<ThreadWorkState> => {
    const runtime = this.readyRuntime(orgId);
    if (runtime !== undefined) {
      return runtime.threadWorkState(threadId);
    }
    const lifecycle = await this.lifecycleOf(orgId);
    const active = await lifecycle.activeByThread(threadId);
    const jobs = this.terminalSessions?.jobRegistry().list({ orgId }) ?? [];
    const runningBackgroundJobs = jobs.filter(
      (job) => job.threadId === threadId && job.status === 'running' && job.notifyOnExit === true,
    ).length;
    const queuedMessages = (await listQueuedThreadMessages(this.persistence, orgId, threadId))
      .length;
    return {
      activeRunId: active?.runId ?? null,
      runningSubagents: 0,
      runningBackgroundJobs,
      queuedMessages,
      pendingReports: 0,
    };
  };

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

  override resolveToolScope = async (input: LocalToolScopeInput): Promise<LocalToolScope | null> =>
    (await this.ensure(input.orgId)).resolveToolScope(input);

  override tickWaitTimers = async (orgId: string): Promise<number> =>
    (await this.ensure(orgId)).tickWaitTimers();

  override wakeRuns = async (orgId: string, wakeKey: string, agentId?: string): Promise<number> =>
    (await this.ensure(orgId)).wakeRuns(wakeKey, agentId);

  override resumeDelegatedApproval = async (
    input: DelegatedApprovalResumeInput,
  ): Promise<boolean> =>
    this.readyRuntime(input.orgId)?.delegatedApprovals?.resolve(
      input.runId,
      input.interruptId,
      input.plan,
      input.note,
    ) ?? false;

  override async cancel(orgId: string, runId: string, reason?: string): Promise<CancelRunResponse> {
    const runtime = this.readyRuntime(orgId);
    if (runtime !== undefined) {
      const rec = await runtime.lifecycle.get(runId);
      if (!rec) {
        throw new RunNotFoundException(runId);
      }
      await runtime.cancel(runId, reason);
      return { ok: true };
    }
    const lifecycle = await this.lifecycleOf(orgId);
    const rec = await lifecycle.get(runId);
    if (!rec) {
      throw new RunNotFoundException(runId);
    }
    await cancelThreadRun(detachedRunControlDeps(lifecycle), runId, reason);
    return { ok: true };
  }

  override async stopDelegatedThread(
    orgId: string,
    parentThreadId: string,
    childThreadId: string,
  ): Promise<boolean> {
    const runtime = this.readyRuntime(orgId);
    if (runtime === undefined) {
      return false;
    }
    return await runtime.stopDelegateThread(parentThreadId, childThreadId);
  }

  override async retry(orgId: string, runId: string): Promise<RetryRunResponse> {
    const runtime = this.readyRuntime(orgId);
    if (runtime !== undefined) {
      const rec = await runtime.lifecycle.get(runId);
      if (!rec) {
        throw new RunNotFoundException(runId);
      }
      return runtime.retry(runId);
    }
    const lifecycle = await this.lifecycleOf(orgId);
    const rec = await lifecycle.get(runId);
    if (!rec) {
      throw new RunNotFoundException(runId);
    }
    const result = await retryThreadRun(detachedRunControlDeps(lifecycle), runId);
    this.kickRuntimeWhenReady(orgId);
    return result;
  }
}
