import {
  DEFAULT_LEASE_RENEW_MS,
  DEFAULT_LEASE_TTL_MS,
  EVENT_TYPES,
  RUN_NON_TERMINAL,
  RUN_STOP_CANCEL_REASON,
} from '../constants.ts';
import { codedRunError } from '../domain/errors.ts';
import { isLiveOnlySessionEvent } from '../domain/live-only-session-events.ts';
import type { Event } from '../domain/snapshot.ts';
import { CONSOLE_LOGGER } from '../ports/logger.ts';
import type { RunLifecycleStatus } from '../ports/run-lifecycle-store.ts';
import type { SessionEvent } from '../ports/session.ts';
import type { GraphOpts } from './graph.ts';
import type {
  BackgroundReportInput,
  BackgroundSpawnHandle,
  BackgroundSpawnRegistry,
  ChildAbortRegistry,
} from './graph-spawn.ts';
import { emitHook, type HookEmitCtx } from './hooks/emit-hook.ts';
import {
  engineSeqOf,
  eventToSessionEvent,
  runFailedEvent,
  runStartedEvent,
} from './run-engine-events.ts';
import { prepareExecuteGraphOpts } from './run-engine-prepare.ts';
import type { SegmentCtx, SegmentEnv } from './run-engine-segment.ts';
import {
  admit,
  failMessageOf,
  flushJournal,
  guardedTransition,
  runSegment,
} from './run-engine-segment.ts';
import {
  DEFAULT_DELIVERY_SETTINGS,
  type DeliverySettings,
  type RunEngine,
  type RunEngineDeps,
  type RunTargetOpts,
} from './run-engine-types.ts';
import { runHarnessTurn } from './run-harness-segment.ts';

export type { DeliverySettings, RunEngine, RunEngineDeps, RunTargetOpts };

interface RunRuntime {
  abort: AbortController;
  renewTimer: ReturnType<typeof setInterval> | null;
  leaseLost: boolean;
}
const CHILD_TERMINAL_STATUS: Record<string, RunLifecycleStatus> = {
  [EVENT_TYPES.RUN_COMPLETED]: 'completed',
  [EVENT_TYPES.RUN_FAILED]: 'failed',
  [EVENT_TYPES.CANCELLED]: 'cancelled',
};
interface ChildRunJournal {
  spawnId: string;
  tail: Promise<void>;
  epoch: number;
  running: boolean;
  closed: boolean;
  ready: Promise<void>;
  live: SessionEvent[];
  liveAt: number;
}
function createChildAbortRegistry(): ChildAbortRegistry {
  const bySpawnId = new Map<string, AbortController>();
  return {
    register: (spawnId, controller) => {
      bySpawnId.set(spawnId, controller);
    },
    release: (spawnId) => {
      bySpawnId.delete(spawnId);
    },
    abort: (spawnId, reason) => {
      const controller = bySpawnId.get(spawnId);
      if (controller === undefined) {
        return false;
      }
      controller.abort(reason);
      return true;
    },
  };
}
const DEFAULT_BACKGROUND_SETTLED_TTL_MS = 15 * 60_000;
const DEFAULT_BACKGROUND_MAX_SETTLED = 200;
const HOOK_CACHE_PRUNE_THRESHOLD = 64;

export interface BackgroundSpawnRegistryOptions {
  settledTtlMs?: number;
  maxSettled?: number;
  now?: () => number;
}

interface BackgroundSpawnEntry {
  handle: BackgroundSpawnHandle;
  controller: AbortController;
  promise: Promise<BackgroundSpawnHandle>;
  settledAt: number | null;
}

export function createBackgroundSpawnRegistry(
  onSettled?: () => void,
  options?: BackgroundSpawnRegistryOptions,
): BackgroundSpawnRegistry {
  const settledTtlMs = Math.max(0, options?.settledTtlMs ?? DEFAULT_BACKGROUND_SETTLED_TTL_MS);
  const maxSettled = Math.max(0, options?.maxSettled ?? DEFAULT_BACKGROUND_MAX_SETTLED);
  const now = options?.now ?? (() => Date.now());
  const byRun = new Map<string, Map<string, BackgroundSpawnEntry>>();
  const runMap = (runId: string): Map<string, BackgroundSpawnEntry> => {
    let map = byRun.get(runId);
    if (map === undefined) {
      map = new Map();
      byRun.set(runId, map);
    }
    return map;
  };
  const removeEntry = (runId: string, spawnId: string): void => {
    const map = byRun.get(runId);
    if (map === undefined) {
      return;
    }
    map.delete(spawnId);
    if (map.size === 0) {
      byRun.delete(runId);
    }
  };
  const pruneSettled = (): void => {
    const current = now();
    const settled: Array<{ runId: string; spawnId: string; settledAt: number }> = [];
    for (const [runId, map] of [...byRun.entries()]) {
      for (const [spawnId, entry] of [...map.entries()]) {
        if (entry.handle.status === 'running') {
          continue;
        }
        const at = entry.settledAt ?? entry.handle.lastActivityAt;
        if (current - at > settledTtlMs) {
          removeEntry(runId, spawnId);
        } else {
          settled.push({ runId, spawnId, settledAt: at });
        }
      }
    }
    if (settled.length > maxSettled) {
      settled.sort((left, right) => left.settledAt - right.settledAt);
      const excess = settled.length - maxSettled;
      for (let i = 0; i < excess; i += 1) {
        const victim = settled[i];
        if (victim !== undefined) {
          removeEntry(victim.runId, victim.spawnId);
        }
      }
    }
  };
  const allEntries = (): BackgroundSpawnEntry[] => {
    const entries: BackgroundSpawnEntry[] = [];
    for (const map of byRun.values()) {
      entries.push(...map.values());
    }
    return entries;
  };
  return {
    track: ({ runId, threadId, spawnId, agentId, agentName, controller, run }) => {
      pruneSettled();
      const handle: BackgroundSpawnHandle = {
        runId,
        threadId,
        spawnId,
        agentId,
        ...(agentName !== undefined ? { agentName } : {}),
        status: 'running',
        lastActivityAt: now(),
      };
      const entry: BackgroundSpawnEntry = {
        handle,
        controller,
        settledAt: null,
        promise: run(controller.signal)
          .then((item) => {
            handle.status = item.error ? 'failed' : 'done';
            if (item.output !== undefined) {
              handle.output = item.output;
            }
            if (item.error !== undefined) {
              handle.error = item.error;
            }
            if (item.blocked !== undefined) {
              handle.blocked = item.blocked;
            }
            if (item.budget !== undefined) {
              handle.budget = item.budget;
            }
            if (item.quota !== undefined) {
              handle.quota = item.quota;
            }
            if (item.usage !== undefined) {
              handle.usage = item.usage;
            }
            if (item.effects !== undefined) {
              handle.effects = item.effects;
            }
            if (item.caps !== undefined) {
              handle.caps = item.caps;
            }
            if (item.toolUse !== undefined) {
              handle.toolUse = item.toolUse;
            }
            const settledAt = now();
            handle.lastActivityAt = settledAt;
            entry.settledAt = settledAt;
            pruneSettled();
            return handle;
          })
          .catch((err) => {
            handle.status = 'failed';
            handle.error = {
              code: 'spawn_error',
              message: err instanceof Error ? err.message : String(err),
            };
            const settledAt = now();
            handle.lastActivityAt = settledAt;
            entry.settledAt = settledAt;
            pruneSettled();
            return handle;
          }),
      };
      runMap(runId).set(spawnId, entry);
      if (onSettled !== undefined) {
        void entry.promise.then(onSettled);
      }
      return entry.promise;
    },
    isTracked: (runId, spawnId) => byRun.get(runId)?.has(spawnId) ?? false,
    hasRunning: () => allEntries().some((entry) => entry.handle.status === 'running'),
    list: (runId) => {
      pruneSettled();
      return [...(byRun.get(runId)?.values() ?? [])].map((entry) => entry.handle);
    },
    listByThread: (threadId) => {
      pruneSettled();
      return allEntries()
        .filter((entry) => entry.handle.threadId === threadId)
        .map((entry) => entry.handle);
    },
    abortRun: (runId, reason) => {
      for (const entry of byRun.get(runId)?.values() ?? []) {
        if (entry.handle.status === 'running') {
          entry.controller.abort(reason);
        }
      }
    },
    abortSpawn: (spawnId, reason) => {
      let hit = false;
      for (const entry of allEntries()) {
        if (entry.handle.spawnId === spawnId && entry.handle.status === 'running') {
          entry.controller.abort(reason);
          hit = true;
        }
      }
      return hit;
    },
    abortAll: (reason) => {
      for (const entry of allEntries()) {
        if (entry.handle.status === 'running') {
          entry.controller.abort(reason);
        }
      }
      byRun.clear();
    },
    compact: (runId, spawnId) => {
      const entry = byRun.get(runId)?.get(spawnId);
      if (entry === undefined || entry.handle.status === 'running') {
        return;
      }
      delete entry.handle.output;
      delete entry.handle.effects;
      delete entry.handle.toolUse;
      pruneSettled();
    },
  };
}
export function createRunEngine(deps: RunEngineDeps): RunEngine {
  const leaseTtl = deps.leaseTtlMs ?? DEFAULT_LEASE_TTL_MS;
  const renewMs = deps.renewMs ?? DEFAULT_LEASE_RENEW_MS;
  const active: Set<RunRuntime> = new Set();
  const byRun = new Map<string, RunRuntime>();
  const childAborts = createChildAbortRegistry();
  const runLogger = deps.logger ?? CONSOLE_LOGGER;
  const pendingBackgroundReports = new Set<Promise<void>>();
  const idleWaiters: Set<() => void> = new Set();
  const backgroundSpawns = createBackgroundSpawnRegistry(() => {
    queueMicrotask(() => queueMicrotask(notifyIdle));
  });
  const hookCache = new Map<string, HookEmitCtx>();
  let pruningHooks = false;
  function releaseHookCacheEntry(runId: string): void {
    const hooks = hookCache.get(runId);
    if (hooks === undefined) {
      return;
    }
    hookCache.delete(runId);
    void hooks.bus.close().catch(() => {});
  }
  function pruneTerminalHookCache(): void {
    if (pruningHooks || hookCache.size === 0) {
      return;
    }
    pruningHooks = true;
    const candidateIds = [...hookCache.keys()].filter((id) => !byRun.has(id));
    void (async () => {
      try {
        for (const id of candidateIds) {
          if (byRun.has(id) || !hookCache.has(id)) {
            continue;
          }
          const rec = await deps.lifecycle.get(id).catch(() => undefined);
          if (rec === undefined) {
            continue;
          }
          if (rec === null || !RUN_NON_TERMINAL.includes(rec.status)) {
            releaseHookCacheEntry(id);
          }
        }
      } finally {
        pruningHooks = false;
      }
    })();
  }
  function envWith(
    threadId: string,
    runId: string,
    leaseLost: () => boolean,
    delivery: DeliverySettings,
  ): SegmentEnv {
    return {
      lifecycle: deps.lifecycle,
      events: deps.events,
      live: (events) => deps.live?.(threadId, runId, events),
      liveFlushMs: delivery.liveFlushMs,
      journalBatch: delivery.journalBatch,
      isLeaseLost: leaseLost,
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      logger: runLogger,
    };
  }
  function isIdle(): boolean {
    return (
      active.size === 0 && !backgroundSpawns.hasRunning() && pendingBackgroundReports.size === 0
    );
  }
  function notifyIdle(): void {
    if (!isIdle()) {
      return;
    }
    for (const waiter of idleWaiters) {
      waiter();
    }
    idleWaiters.clear();
  }
  function reportBackground(input: BackgroundReportInput): void {
    if (deps.backgroundReport === undefined) {
      return;
    }
    const compactDelivered = (): void => {
      backgroundSpawns.compact?.(input.runId, input.spawnId);
    };
    let result: unknown;
    try {
      result = deps.backgroundReport(input);
    } catch (error) {
      runLogger.warn('background report failed', { error });
      compactDelivered();
      return;
    }
    if (
      result === null ||
      typeof result !== 'object' ||
      typeof (result as { then?: unknown }).then !== 'function'
    ) {
      compactDelivered();
      return;
    }
    const pending = Promise.resolve(result as PromiseLike<void>).then(
      () => undefined,
      (error: unknown) => {
        runLogger.warn('background report failed', { error });
      },
    );
    pendingBackgroundReports.add(pending);
    void pending.then(() => {
      pendingBackgroundReports.delete(pending);
      compactDelivered();
      notifyIdle();
    });
  }
  function haltRun(run: RunRuntime, runId?: string, reason?: string): void {
    run.abort.abort(reason);
    if (run.renewTimer !== null) {
      clearInterval(run.renewTimer);
      run.renewTimer = null;
    }
    active.delete(run);
    if (runId !== undefined) {
      if (byRun.get(runId) === run) {
        byRun.delete(runId);
      }
    }
    notifyIdle();
  }
  function stop(reason?: string): void {
    for (const run of [...active]) {
      haltRun(run, undefined, reason);
    }
    byRun.clear();
    backgroundSpawns.abortAll(reason ?? 'engine stopped');
    for (const hooks of hookCache.values()) {
      void hooks.bus.close();
    }
    hookCache.clear();
  }
  async function execute(runId: string, opts: RunTargetOpts): Promise<void> {
    const record = await deps.lifecycle.get(runId);
    if (
      record === null ||
      record.status !== 'running' ||
      record.leaseInstanceId !== deps.instanceId
    ) {
      throw codedRunError('lease_stale', `run ${runId} not owned by ${deps.instanceId}`);
    }
    const epoch = record.leaseEpoch;
    const run: RunRuntime = { abort: new AbortController(), renewTimer: null, leaseLost: false };
    active.add(run);
    byRun.set(runId, run);
    const signal = run.abort.signal;
    const env = envWith(
      record.threadId,
      runId,
      () => run.leaseLost,
      deps.delivery?.() ?? DEFAULT_DELIVERY_SETTINGS,
    );
    run.renewTimer = setInterval(() => {
      void deps.lifecycle
        .renewLease(runId, deps.instanceId, leaseTtl)
        .then((ok) => {
          if (!ok) {
            run.leaseLost = true;
            runLogger.warn('lease lost', { runId, instanceId: deps.instanceId });
            run.abort.abort(codedRunError('lease_stale', 'lease lost'));
          }
        })
        .catch((err) => {
          runLogger.warn('lease renewal failed', { runId, error: err });
        });
    }, renewMs);
    try {
      const ctx: SegmentCtx = {
        runId,
        epoch,
        pending: [admit(env, runId, runStartedEvent(record.attempt))],
        live: [],
      };
      if (!(await flushJournal(env, ctx))) {
        return;
      }
      const childRuns = new Map<string, ChildRunJournal>();
      const agents = opts.agents ?? deps.agents;
      const runtimeOnlyAgent = (agentId: string): boolean =>
        (agents.list?.(opts.agent) ?? []).some(
          (entry) => entry.id === agentId && entry.plugin !== undefined,
        );
      const startChildRun = (
        spawnId: string,
        agentId: string,
        agentName: string | undefined,
        runtimeOnly = runtimeOnlyAgent(agentId),
      ): ChildRunJournal => {
        const existing = childRuns.get(spawnId);
        if (existing !== undefined) {
          return existing;
        }
        const born: ChildRunJournal = {
          spawnId,
          tail: Promise.resolve(),
          epoch: 0,
          running: false,
          closed: false,
          ready: Promise.resolve(),
          live: [],
          liveAt: Date.now(),
        };
        childRuns.set(spawnId, born);
        born.ready = deps.lifecycle
          .create({
            runId: spawnId,
            threadId: record.threadId,
            agentId: runtimeOnly ? '' : agentId,
            agentName: agentName ?? record.agentName ?? '',
            parentRunId: runId,
            ...(record.attribution === undefined ? {} : { attribution: record.attribution }),
          })
          .then(async (created) => {
            born.epoch = created.leaseEpoch;
            const running = await deps.lifecycle.transition(created.runId, created.leaseEpoch, {
              from: 'queued',
              to: 'running',
            });
            born.epoch = running.leaseEpoch;
            born.running = true;
          });
        born.tail = born.ready.catch(() => undefined);
        return born;
      };
      const ensureChildRun = (
        spawnId: string,
        agentId: string,
        agentName?: string,
        runtimeOnly?: boolean,
      ): Promise<void> => startChildRun(spawnId, agentId, agentName, runtimeOnly).ready;
      const flushChildLive = (journal: ChildRunJournal): void => {
        if (journal.live.length === 0) {
          return;
        }
        const batch = journal.live.splice(0, journal.live.length);
        deps.live?.(record.threadId, journal.spawnId, batch);
        journal.liveAt = Date.now();
      };
      const childJournal = (spawnId: string, ev: Event): void => {
        const existing = childRuns.get(spawnId);
        let entry: ChildRunJournal;
        if (existing === undefined) {
          const childAgent = agents.resolve(ev.agentId, opts.agent);
          const childAgentId = childAgent?.id ?? ev.agentId ?? record.agentId ?? '';
          entry = startChildRun(spawnId, childAgentId, childAgent?.name ?? record.agentName);
        } else {
          entry = existing;
        }
        const journal = entry;
        const mapped = eventToSessionEvent(ev);
        const terminal = CHILD_TERMINAL_STATUS[ev.type];
        journal.tail = journal.tail
          .then(() => {
            if (mapped === null) {
              return undefined;
            }
            if (isLiveOnlySessionEvent(mapped)) {
              journal.live.push({ ...mapped, runId: spawnId } as SessionEvent);
              if (
                Date.now() - journal.liveAt >=
                (deps.delivery?.() ?? DEFAULT_DELIVERY_SETTINGS).liveFlushMs
              ) {
                flushChildLive(journal);
              }
              return undefined;
            }
            flushChildLive(journal);
            const engSeq = engineSeqOf(ev);
            const withRun = {
              ...mapped,
              runId: spawnId,
              ...(engSeq === undefined ? {} : { engSeq }),
            } as SessionEvent;
            const seq = deps.events.next(spawnId);
            const full = { ...withRun, seq } as SessionEvent;
            return Promise.resolve(deps.events.appendForThread(record.threadId, spawnId, [full]));
          })
          .then(() => {
            if (terminal === undefined || journal.closed) {
              return undefined;
            }
            journal.closed = true;
            return deps.lifecycle
              .transition(spawnId, journal.epoch, {
                from: journal.running ? 'running' : 'queued',
                to: terminal,
              })
              .then(() => {});
          })
          .catch((error) => {
            runLogger.warn('child run journal failed', {
              runId,
              spawnId: journal.spawnId,
              error,
            });
          });
      };
      let graphOpts: GraphOpts | undefined;
      if (hookCache.size >= HOOK_CACHE_PRUNE_THRESHOLD) {
        pruneTerminalHookCache();
      }
      if (opts.agent.engine?.kind === 'harness') {
        try {
          await runHarnessTurn({ deps, opts, runId, signal, env, logger: runLogger });
        } catch (err) {
          if (
            env.isLeaseLost() ||
            (
              err as {
                code?: string;
              }
            ).code === 'lease_stale'
          ) {
            return;
          }
          await guardedTransition(env, runId, epoch, {
            from: 'running',
            to: 'failed',
            events: [runFailedEvent(failMessageOf(err))],
          });
        }
      } else {
        try {
          graphOpts = await prepareExecuteGraphOpts({
            deps,
            opts,
            runId,
            signal,
            hookCache,
            runLogger,
            childJournal,
            ensureChildRun,
            childAborts,
            backgroundSpawns,
            ...(deps.backgroundReport === undefined ? {} : { backgroundReport: reportBackground }),
          });
        } catch (err) {
          if (
            env.isLeaseLost() ||
            (
              err as {
                code?: string;
              }
            ).code === 'lease_stale'
          ) {
            return;
          }
          await guardedTransition(env, runId, epoch, {
            from: 'running',
            to: 'failed',
            events: [runFailedEvent(failMessageOf(err))],
          });
          return;
        }
        await runSegment(env, runId, epoch, graphOpts);
      }
      const terminal = await deps.lifecycle
        .get(runId)
        .then((rec) => rec !== null && !RUN_NON_TERMINAL.includes(rec.status))
        .catch(() => false);
      if (terminal) {
        const hooks = opts.hooksEmit ?? hookCache.get(runId) ?? graphOpts?.hooks;
        if (hooks !== undefined) {
          hookCache.delete(runId);
          await hooks.bus.close();
          await emitHook(hooks, 'SessionEnd', {});
        }
      }
    } finally {
      haltRun(run, runId);
      pruneTerminalHookCache();
    }
  }
  function abort(runId: string, reason = RUN_STOP_CANCEL_REASON): void {
    releaseHookCacheEntry(runId);
    const run = byRun.get(runId);
    if (run !== undefined) {
      run.abort.abort(reason);
      backgroundSpawns.abortRun(runId, reason);
      return;
    }
    if (backgroundSpawns.abortSpawn(runId, reason)) {
      return;
    }
    childAborts.abort(runId, reason);
  }
  function isActive(runId: string): boolean {
    return byRun.has(runId);
  }
  function backgroundListByThread(threadId: string): BackgroundSpawnHandle[] {
    return backgroundSpawns.listByThread(threadId);
  }
  function whenIdle(): Promise<void> {
    if (isIdle()) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      idleWaiters.add(resolve);
    });
  }
  return {
    execute,
    isActive,
    abort,
    stop,
    whenIdle,
    close: stop,
    backgroundListByThread,
  };
}
