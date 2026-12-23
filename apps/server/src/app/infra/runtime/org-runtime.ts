import {
  CONSOLE_LOGGER,
  createRunClaimer,
  createRunEngine,
  createRunEventBus,
  createRunEventFeed,
  createRuntime,
  type RunClaimer,
  type RunEngine,
  type RuntimeHandle,
  type SessionHandle,
} from 'harnesys';
import { enqueueThreadMessage } from '../org-sqlite/thread-message-queue.store.ts';
import { type ApprovalResumeSweep, createApprovalResumeSweep } from './approval-resume-sweep.ts';
import { createBranchSeed } from './branch-state-seed.ts';
import { createDelegatedApprovalHub, delegatedResolveHook } from './delegated-approval-hub.ts';
import { runInHostToolScope } from './host-tool-scope.ts';
import { wireOrgPlugins } from './org-plugin-wiring.ts';
import { createOrgRunStores, openRunStoreSession } from './org-run-stores.ts';
import type { OrgRuntime, OrgRuntimeDeps, OrgStoreScope } from './org-runtime.types.ts';
import { createAgentsResolve } from './org-runtime-agents.ts';
import { createTrackedBackgroundReportFn } from './org-runtime-background-report.ts';
import { createOrgRuntimeCloser } from './org-runtime-close.ts';
import { createOrgCompactGuard } from './org-runtime-compact-guard.ts';
import { compactRequestDepsOf, requestThreadCompact } from './org-runtime-compact-request.ts';
import { createCompactionChannel } from './org-runtime-compaction-channel.ts';
import { createOrgRuntimeModelsPort } from './org-runtime-models.ts';
import { createOrgEventPublisher } from './org-runtime-publish.ts';
import { createSteeringChannel, drainThreadQueueSoon, wireOrgQueue } from './org-runtime-queue.ts';
import { createOrgRunControl, emitSpawnFailure } from './org-runtime-run-control.ts';
import { createRunTargetResolver } from './org-runtime-run-target.ts';
import { cancelThreadRun, retryThreadRun, sendThreadMessage } from './org-runtime-runs.ts';
import { createRuntimeSessionFor } from './org-runtime-session-for.ts';
import { createOrgToolInvoker } from './org-runtime-tools.ts';
import { createOrgWaitTicker } from './org-runtime-wait.ts';
import { orgPackInputs, wireOrgPacks } from './packs/wire-org-packs.ts';
import { PendingCheckpointSink } from './pending-checkpoint.sink.ts';
import { pendingThreadReportsOf } from './pending-thread-reports.ts';
import { scopeOf, type TargetCache } from './prepare-org-target.ts';
import { recoverIssueExecutionsIfPresent } from './recover-issue-executions.ts';
import { recoverOrphanedRuns } from './recover-orphaned-runs.ts';
import { recoverStaleWorktrees } from './recover-stale-worktrees.ts';
import { RuntimeStateStore } from './runtime-state.adapter.ts';
import { threadWorkStateFor } from './thread-work-state.ts';
import {
  removeThreadHistoryEvent,
  truncateThreadHistory,
  undoThreadCompaction,
} from './truncate-thread-state.ts';
import type { ThreadSessionRef } from './wait-ticker.ts';
import { reconcileWorkspaces } from './workspace-target.ts';

export async function openOrgRuntime(deps: OrgRuntimeDeps): Promise<OrgRuntime> {
  await deps.catalog.refresh();
  await deps.orgSettings.load(deps.orgId);
  const session = await openRunStoreSession(deps.persistence, deps.orgId);
  const pendingReports = pendingThreadReportsOf(deps);
  const targetCache: TargetCache = new Map();
  const eventBus = createRunEventBus({
    onPublish: createOrgEventPublisher({
      orgId: deps.orgId,
      kysely: session.kysely,
      kyselyReader: session.kyselyReader,
      threadDirOf: (threadId) => deps.layout.threadDir(deps.orgId, threadId),
      ...(deps.threadEvents === undefined ? {} : { threadEvents: deps.threadEvents }),
      ...(deps.logger === undefined ? {} : { logger: deps.logger }),
    }),
  });
  const stores = createOrgRunStores(deps, session, { targetCache }, (threadId, runId, events) =>
    eventBus.publish(threadId, runId, events),
  );
  const { runEvents, runLifecycle, checkpoints, reconcileApprovals, shouldReap } = stores;
  const checkpointSink = new PendingCheckpointSink(checkpoints);
  await recoverOrphanedRuns({
    session,
    orgId: deps.orgId,
    lifecycle: runLifecycle,
    enqueueReport: async (input) => {
      await enqueueThreadMessage(deps.transactions, deps.persistence, deps.orgId, input);
    },
    logger: deps.logger,
  });
  await recoverIssueExecutionsIfPresent({
    orgId: deps.orgId,
    executions: deps.issueExecutions,
    lifecycle: runLifecycle,
    journal: deps.journal,
    ...(deps.issueEvents === undefined ? {} : { events: deps.issueEvents }),
  });
  if (deps.worktrees && deps.sourceDriver && deps.worktreeEvents) {
    await recoverStaleWorktrees({
      orgId: deps.orgId,
      worktrees: deps.worktrees,
      worktreeEvents: deps.worktreeEvents,
      driver: deps.sourceDriver,
      machineConfig: deps.machineConfig,
    }).catch(() => {});
  }
  reconcileWorkspaces(deps);
  const feed = createRunEventFeed({
    events: runEvents,
    lifecycle: runLifecycle,
    bus: eventBus,
  });
  const instanceId = `relay-${deps.machineConfig.get().id}`;
  const modelsPort = createOrgRuntimeModelsPort(deps);
  const threadSessions = new Map<string, ThreadSessionRef>();
  const sessionRequested = new Map<string, string[]>();
  const sessionRequestedModes = new Map<string, string | undefined>();
  const engineSnapshot =
    deps.browserEngines !== undefined ? await deps.browserEngines.snapshot() : undefined;
  const plugin = await wireOrgPlugins(deps.plugins, deps.orgId);
  const { registrations: packRegistrations } = wireOrgPacks({
    ...orgPackInputs(deps, engineSnapshot, runEvents, pendingReports),
    baseRegistry: () => plugin.makeRegistry(),
  });
  const agentsResolve = await createAgentsResolve(deps, plugin);
  const storeScope: OrgStoreScope = {
    transactions: deps.transactions,
    persistence: deps.persistence,
    orgId: deps.orgId,
  };
  let claimer: RunClaimer | undefined;
  const delegatedApprovals = createDelegatedApprovalHub(deps);
  const modelGate = deps.modelGateFactory?.forOrg(deps.orgId);
  const engine: RunEngine = createRunEngine({
    lifecycle: runLifecycle,
    events: runEvents,
    instanceId,
    delegatedApprovals,
    delivery: () => {
      const delivery = deps.orgSettings.get(deps.orgId).delivery;
      return { liveFlushMs: delivery.liveFlushMs, journalBatch: delivery.journalBatch };
    },
    live: (threadId, runId, events) => feed.publish(threadId, runId, events),
    models: modelsPort,
    toolRegistry: plugin.makeRegistry(),
    skills: plugin.skills,
    toolMessages: 'ordered',
    agents: agentsResolve,
    packRegistrations,
    ...(modelGate ? { modelGate } : {}),
    logger: CONSOLE_LOGGER,
    backgroundReport: createTrackedBackgroundReportFn({
      ...storeScope,
      pendingReports,
      drain: () => drainMessageQueue,
      kick: () => claimer?.kick(),
      onSpawnFailed: (failure) => emitSpawnFailure(deps.threadEvents, deps.orgId, failure),
      logger: deps.logger,
    }),
  });

  const agentRunControl = createOrgRunControl(engine, runEvents, storeScope);
  const threadWorkState = threadWorkStateFor(deps, runLifecycle, engine, pendingReports);

  const steering = createSteeringChannel(deps.persistence, deps.orgId);
  const compaction = createCompactionChannel({
    orgId: deps.orgId,
    provider: deps.persistence,
    transactions: deps.transactions,
    lifecycle: runLifecycle,
    feed,
  });
  const resolveRunTarget = createRunTargetResolver({
    deps,
    plugin,
    agentsResolve,
    packRegistrations,
    requestedModes: sessionRequestedModes,
    targetCache,
    sessionRequested,
    events: runEvents,
    lifecycle: runLifecycle,
    feed,
    steering,
    compaction,
    runControl: agentRunControl,
  });

  const branchSeed = createBranchSeed({
    orgId: deps.orgId,
    persistence: deps.persistence,
    sessions: threadSessions,
    threads: deps.threads,
    events: runEvents,
    lifecycle: runLifecycle,
    stateFactory: (_threadId, runId, sessionId) =>
      new RuntimeStateStore(
        deps.orgId,
        sessionId,
        runId,
        { kysely: session.kysely, kyselyReader: session.kyselyReader },
        checkpointSink,
      ),
  });
  let sessionFor!: (threadId: string, agentId: string) => Promise<SessionHandle>;
  let resumeSweep: ApprovalResumeSweep | undefined;
  let sweepAgentChangeParks: (() => Promise<void>) | undefined;
  claimer = createRunClaimer({
    lifecycle: runLifecycle,
    engine,
    instanceId,
    withScope: (target, execute) =>
      runInHostToolScope(scopeOf(deps.orgId, target, deps.machineConfig.get().id), execute),
    targets: {
      resolve: async (threadId, runId) => {
        if (runId !== undefined) {
          await runEvents.latestSeq(runId);
        }
        const state = await branchSeed.seededRunState(threadId, runId ?? null);
        return resolveRunTarget(threadId, state, runId === undefined ? {} : { runId });
      },
    },
    onComplete: (record) =>
      drainThreadQueueSoon(drainMessageQueue, () => claimer?.kick(), record.threadId),
    onSweep: () => {
      void reconcileApprovals();
      void resumeSweep?.sweep();
      void sweepAgentChangeParks?.();
    },
    shouldReap,
  });
  claimer.kick();

  const runtime: RuntimeHandle = await createRuntime({
    models: modelsPort,
    agents: agentsResolve,
    lifecycle: runLifecycle,
    events: runEvents,
    feed,
    claimer,
    instanceId,
    packs: packRegistrations,
    targets: {
      resolve: async (threadId, runId) => {
        const state = await branchSeed.seededRunState(threadId, runId ?? null);
        return resolveRunTarget(threadId, state, { runId });
      },
    },
    logger: CONSOLE_LOGGER,
  });

  sessionFor = createRuntimeSessionFor(deps, runtime, branchSeed, targetCache, threadSessions);
  const historyDeps = () => ({
    lifecycle: runLifecycle,
    events: runEvents,
    sessions: threadSessions,
    sessionFor,
    abortRun: (runId: string, reason?: string) => engine.abort(runId, reason),
  });

  resumeSweep =
    deps.approvals && deps.claims && deps.commands
      ? createApprovalResumeSweep({
          provider: deps.persistence,
          orgId: deps.orgId,
          approvals: deps.approvals,
          claims: deps.claims,
          commands: deps.commands,
          hub: deps.hub,
          lifecycle: runLifecycle,
          sessionFor,
          ...delegatedResolveHook(delegatedApprovals),
          ...(deps.approvalEvents === undefined ? {} : { approvalEvents: deps.approvalEvents }),
          ...(deps.logger === undefined ? {} : { logger: deps.logger }),
        })
      : undefined;

  const waitTicker = createOrgWaitTicker(deps, session, runLifecycle, runEvents, () =>
    claimer?.kick(),
  );

  const runControl = {
    lifecycle: runLifecycle,
    requestedSkills: sessionRequested,
    requestedModes: sessionRequestedModes,
    sessionFor,
    kick: () => claimer?.kick(),
  };

  const queueWiring = await wireOrgQueue({
    deps,
    storeScope,
    runControl,
    preemptTimerWait: (record) => waitTicker.preemptSleep(record),
  });
  const { drainMessageQueue, queueOps } = queueWiring;
  sweepAgentChangeParks = queueWiring.agentChangeParkSweep?.sweep;
  const compactGuard = createOrgCompactGuard({
    runCompact: (threadId, guardSignal, onRun) =>
      requestThreadCompact(
        compactRequestDepsOf(deps, compaction, runLifecycle, runControl.kick),
        threadId,
        guardSignal,
        onRun,
      ),
    undo: (threadId) => undoThreadCompaction(historyDeps(), threadId),
  });
  const closer = createOrgRuntimeCloser({
    runtime,
    plugin,
    engine,
    claimerOf: () => claimer,
    threadSessions,
    targetCache,
    sessionRequested,
    sessionRequestedModes,
    drainRunEvents: () => runEvents.close(),
    ...(deps.logger === undefined ? {} : { logger: deps.logger }),
  });
  return {
    orgId: deps.orgId,
    lifecycle: runLifecycle,
    events: runEvents,
    feed,
    sessionFor,
    send: (input) => sendThreadMessage(runControl, input),
    ...queueOps,
    compact: (threadId, signal, onRun) => compactGuard.compact(threadId, signal, onRun),
    undoThreadCompact: (threadId) => compactGuard.undoThreadCompact(threadId),
    drainMessageQueue,
    threadWorkState,
    cancel: (runId, reason) =>
      cancelThreadRun(
        { ...runControl, abortRun: (id, why) => engine.abort(id, why) },
        runId,
        reason,
      ),
    retry: (runId) => retryThreadRun(runControl, runId),
    stream: (runId, fromSeq = 0) => feed.subscribe(runId, fromSeq),
    async truncateThread(threadId, threadSeq) {
      return truncateThreadHistory(historyDeps(), threadId, threadSeq);
    },
    async removeThreadEvent(threadId, threadSeq) {
      return removeThreadHistoryEvent(
        { events: runEvents, sessions: threadSessions },
        threadId,
        threadSeq,
      );
    },
    tickWaitTimers: () => waitTicker.tick(),
    wakeRuns: waitTicker.wake,
    listMcpServers: () => plugin.listMcp(),
    reloadMcp: (serverId, entry) => plugin.applyMcp(serverId, entry),
    invokeTool: createOrgToolInvoker({ deps, plugin, packRegistrations }),
    delegatedApprovals,
    ...closer,
  };
}
