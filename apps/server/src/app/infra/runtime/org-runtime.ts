// biome-ignore-all lint/style/noExcessiveLinesPerFile: runtime composition root wires engine, queue, delegation and closer
import {
  type CapabilityScope,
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
import { createHookHttpFetch } from '../http/egress-guard.ts';
import { type ApprovalResumeSweep, createApprovalResumeSweep } from './approval-resume-sweep.ts';
import { createBranchSeed } from './branch-state-seed.ts';
import { createDelegatedApprovalHub, delegatedResolveHook } from './delegated-approval-hub.ts';
import { runInHostToolScope } from './host-tool-scope.ts';
import { createOrgRunStores, openRunStoreSession } from './org-run-stores.ts';
import type {
  OrgRuntime,
  OrgRuntimeDeps,
  OrgRuntimeSendInput,
  OrgStoreScope,
} from './org-runtime.types.ts';
import { createAgentsResolve } from './org-runtime-agents.ts';
import { createTrackedBackgroundReportFn } from './org-runtime-background-report.ts';
import { createOrgRuntimeCloser } from './org-runtime-close.ts';
import { createOrgCompactGuard } from './org-runtime-compact-guard.ts';
import { compactRequestDepsOf, requestThreadCompact } from './org-runtime-compact-request.ts';
import { createCompactionChannel } from './org-runtime-compaction-channel.ts';
import { createOrgDelegationControl, type DelegationControl } from './org-runtime-delegate.ts';
import { createOrgRuntimeModelsPort } from './org-runtime-models.ts';
import { recoverOrgRuntimeOnOpen } from './org-runtime-open-recovery.ts';
import { runTargetPermissionGrants } from './org-runtime-permission-rules.ts';
import { createOrgEventPublisher } from './org-runtime-publish.ts';
import { createSteeringChannel, drainThreadQueueSoon, wireOrgQueue } from './org-runtime-queue.ts';
import { createOrgRunControl, emitSpawnFailure } from './org-runtime-run-control.ts';
import { createRunTargetResolver } from './org-runtime-run-target.ts';
import { cancelThreadRun, retryThreadRun, sendThreadMessage } from './org-runtime-runs.ts';
import { createRuntimeSessionFor } from './org-runtime-session-for.ts';
import { prepareSessionTarget } from './org-runtime-session-target.ts';
import { resolveInitiatorWorkflowTools } from './org-runtime-tool-scope.ts';
import { createOrgToolInvoker } from './org-runtime-tools.ts';
import { createOrgWaitTicker } from './org-runtime-wait.ts';
import { orgPackInputs, wireOrgPacks } from './packs/wire-org-packs.ts';
import { PendingCheckpointSink } from './pending-checkpoint.sink.ts';
import { pendingThreadReportsOf } from './pending-thread-reports.ts';
import { scopeOf, type TargetCache } from './prepare-org-target.ts';
import { RuntimeStateStore } from './runtime-state.adapter.ts';
import { createThreadCacheActivity, isRunTerminalEvent } from './thread-cache-eviction.ts';
import { threadWorkStateFor } from './thread-work-state.ts';
import {
  removeThreadHistoryEvent,
  threadHistoryDepsOf,
  truncateThreadHistory,
  undoThreadCompaction,
} from './truncate-thread-state.ts';
import type { ThreadSessionRef } from './wait-ticker.ts';
import { reconcileWorkspaces } from './workspace-target.ts';

async function resolveMcpWorkspace(
  deps: OrgRuntimeDeps,
  input: { agentId: string; threadId?: string },
  targetCache: TargetCache,
): Promise<{ cwd: string; threadDir?: string }> {
  const fallback = { cwd: deps.layout.orgDir(deps.orgId) };
  if (input.threadId === undefined) {
    return fallback;
  }
  try {
    const prepared = await prepareSessionTarget(deps, input.threadId, input.agentId, targetCache);
    if (prepared === null) {
      return fallback;
    }
    return { cwd: prepared.paths.cwd, threadDir: prepared.threadDir };
  } catch (error) {
    deps.logger.warn(
      { error, threadId: input.threadId, agentId: input.agentId },
      'MCP tool scope workspace unresolved; using org directory',
    );
    return fallback;
  }
}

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
  let scheduleEviction: (threadId: string) => void = () => {};
  const stores = createOrgRunStores(deps, session, { targetCache }, (threadId, runId, events) => {
    eventBus.publish(threadId, runId, events);
    if (events.some(isRunTerminalEvent)) {
      scheduleEviction(threadId);
    }
  });
  const { runEvents, runLifecycle, checkpoints, reconcileApprovals, shouldReap } = stores;
  const checkpointSink = new PendingCheckpointSink(checkpoints);
  await recoverOrgRuntimeOnOpen(deps, session, runLifecycle);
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
  const initialCapabilities = await deps.capabilities.current(deps.orgId);
  const hostPacks = wireOrgPacks({
    ...orgPackInputs(deps, engineSnapshot, runEvents, pendingReports),
    baseRegistry: () => deps.capabilities.baseRegistrySnapshot(deps.orgId),
  });
  deps.capabilities.attachHostPacks(deps.orgId, hostPacks.hostRegistrations);
  const agentsResolve = await createAgentsResolve(deps, initialCapabilities.plugin);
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
    toolRegistry: new Map(),
    toolMessages: 'ordered',
    agents: agentsResolve,
    hookHttpFetch: createHookHttpFetch(),
    ...(deps.harnessRuntime === undefined ? {} : { harness: deps.harnessRuntime }),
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
  const threadActivity = createThreadCacheActivity({
    orgId: deps.orgId,
    threadSessions,
    targetCache,
    sessionRequested,
    sessionRequestedModes,
    lifecycle: runLifecycle,
    engine,
    pendingReports,
    terminalSessions: deps.terminalSessions,
    persistence: deps.persistence,
  });
  scheduleEviction = (threadId) => threadActivity.evictor.schedule(threadId);

  let delegationControl: DelegationControl | undefined;
  let resolveDelegationReady!: () => void;
  const delegationReady = new Promise<void>((resolve) => {
    resolveDelegationReady = resolve;
  });
  const agentRunControl = createOrgRunControl(
    engine,
    runEvents,
    storeScope,
    () => delegationControl,
  );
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
    agentsResolve,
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
    onComplete: (record) => {
      threadActivity.evictor.schedule(record.threadId);
      drainThreadQueueSoon(drainMessageQueue, () => claimer?.kick(), record.threadId);
      void delegationReady
        .then(() => delegationControl?.onRunSettled(record))
        .catch((error: unknown) => {
          deps.logger
            ?.child('delegate')
            .warn(
              { error, runId: record.runId, threadId: record.threadId },
              'delegate settle handler failed',
            );
        });
    },
    onSweep: () => {
      threadActivity.evictor.sweep();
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
    targets: {
      resolve: async (threadId, runId) => {
        const state = await branchSeed.seededRunState(threadId, runId ?? null);
        return resolveRunTarget(threadId, state, { runId });
      },
    },
    logger: CONSOLE_LOGGER,
  });

  sessionFor = createRuntimeSessionFor(deps, runtime, branchSeed, targetCache, threadSessions);
  const abortRun = (runId: string) => engine.abort(runId);
  const historyDeps = () =>
    threadHistoryDepsOf(runLifecycle, runEvents, threadSessions, sessionFor, abortRun);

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
    onDrainStart: threadActivity.markBusy,
    onDrainEnd: threadActivity.unmarkBusy,
  });
  const { drainMessageQueue, queueOps } = queueWiring;
  const sendToThread = (input: OrgRuntimeSendInput) =>
    threadActivity.withBusy(input.threadId, () => sendThreadMessage(runControl, input));
  const stopRun = (runId: string, reason?: string) =>
    cancelThreadRun({ ...runControl, abortRun: (id, why) => engine.abort(id, why) }, runId, reason);
  delegationControl = createOrgDelegationControl({
    ...storeScope,
    threads: deps.threads,
    threadMembers: deps.threadMembers,
    actors: deps.actors,
    agents: deps.agents,
    events: runEvents,
    lifecycle: runLifecycle,
    send: sendToThread,
    enqueueMessage: (input) => queueOps.enqueueMessage(input),
    drain: (threadId) => drainMessageQueue(threadId),
    truncateThread: (threadId, threadSeq) =>
      truncateThreadHistory(historyDeps(), threadId, threadSeq),
    stopRun,
    kick: () => claimer?.kick(),
    threadWorkState,
    pendingReports,
    ...(deps.logger === undefined ? {} : { logger: deps.logger }),
  });
  resolveDelegationReady();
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
    engine,
    claimerOf: () => claimer,
    threadSessions,
    targetCache,
    sessionRequested,
    sessionRequestedModes,
    ...(delegatedApprovals === undefined ? {} : { delegatedApprovals }),
    drainRunEvents: () => runEvents.close(),
    ...(deps.logger === undefined ? {} : { logger: deps.logger }),
  });
  return {
    orgId: deps.orgId,
    lifecycle: runLifecycle,
    events: runEvents,
    feed,
    sessionFor,
    send: sendToThread,
    ...queueOps,
    compact: (threadId, signal, onRun) => compactGuard.compact(threadId, signal, onRun),
    undoThreadCompact: (threadId) => compactGuard.undoThreadCompact(threadId),
    drainMessageQueue,
    threadWorkState,
    cancel: stopRun,
    stopDelegateThread: async (parentThreadId, childThreadId) => {
      const result = await delegationControl?.stopThread(parentThreadId, childThreadId);
      return result?.ok === true;
    },
    retry: (runId) => retryThreadRun(runControl, runId),
    kick: () => claimer?.kick(),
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
    listMcpServers: () => deps.capabilities.listMcp(deps.orgId),
    reloadMcp: (serverId, entry) => deps.capabilities.applyMcp(deps.orgId, serverId, entry),
    invokeTool: async (request) => {
      const state = await deps.capabilities.current(deps.orgId);
      return createOrgToolInvoker({
        deps,
        plugin: state.plugin,
        packRegistrations: state.packRegistrations,
      })(request);
    },
    resolveToolScope: async (input) => {
      const state = await deps.capabilities.current(deps.orgId);
      deps.layout.ensureOrgDir(deps.orgId);
      const agent = await deps.agents.findById(deps.orgId, input.agentId);
      const threadId = input.threadId ?? `mcp:${input.agentId}`;
      const { cwd, threadDir } = await resolveMcpWorkspace(deps, input, targetCache);
      const scope: CapabilityScope = {
        orgId: deps.orgId,
        agentId: input.agentId,
        hostId: deps.machineConfig.get().id,
        sourceIds: agent?.sharedSourceIds ?? [],
        threadId,
        ...(agent?.name === undefined ? {} : { agentName: agent.name }),
        ...(input.runId === undefined ? {} : { runId: input.runId }),
      };
      // Pack factories (files/shell/etc.) read the active host tool scope.
      const resolved = await runInHostToolScope(scope, () =>
        resolveInitiatorWorkflowTools({
          orgId: deps.orgId,
          threadId,
          agentId: input.agentId,
          deps,
          plugin: state.plugin,
          packRegistrations: state.packRegistrations,
          includeWorkflowPolicy: false,
        }),
      );
      if (!resolved.ok) {
        return null;
      }
      const permissionGrants = runTargetPermissionGrants(deps.permissionRules, deps.orgId);
      return {
        registry: resolved.registry,
        cwd,
        ...(threadDir === undefined ? {} : { threadDir }),
        permissions: resolved.permissions,
        exposure: resolved.exposure,
        ...(permissionGrants === undefined ? {} : { permissionGrants }),
        skills: state.plugin.skills,
        ...(input.runId === undefined ? {} : { runId: input.runId }),
      };
    },
    delegatedApprovals,
    ...closer,
  };
}
