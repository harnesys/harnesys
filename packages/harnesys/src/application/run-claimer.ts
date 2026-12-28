import {
  DEFAULT_CLAIMABLE_LIMIT,
  DEFAULT_CLAIMER_SWEEP_MS,
  DEFAULT_LEASE_TTL_MS,
  RUN_NON_TERMINAL,
} from '../constants.ts';
import type { RunLifecycleStore, RunRecord } from '../ports/run-lifecycle-store.ts';
import type { RunTarget, RunTargets } from '../ports/run-targets.ts';
import { runFailedEvent } from './run-engine-events.ts';
import type { RunEngine } from './run-engine-types.ts';
export interface RunClaimer {
  kick(): void;

  halt(): void;
  stop(): void;
}
export function createRunClaimer(deps: {
  lifecycle: RunLifecycleStore;
  targets: RunTargets;
  engine: RunEngine;
  instanceId: string;
  leaseTtlMs?: number;
  sweepMs?: number;
  withScope?: (target: RunTarget, execute: () => Promise<void>) => Promise<void>;
  onComplete?: (record: RunRecord) => void;
  shouldReap?: (record: RunRecord) => boolean | Promise<boolean>;
  onSweep?: () => void | Promise<void>;
}): RunClaimer {
  const leaseTtl = deps.leaseTtlMs ?? DEFAULT_LEASE_TTL_MS;
  const sweepMs = deps.sweepMs ?? DEFAULT_CLAIMER_SWEEP_MS;
  let stopped = false;
  let sweeping = false;
  let kickRequested = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  const executing = new Set<string>();
  function finishWith(record: RunRecord): void {
    if (deps.onComplete !== undefined) {
      deps.onComplete(record);
    }
  }
  async function failUnavailable(rec: RunRecord): Promise<RunRecord | null> {
    try {
      return await deps.lifecycle.transition(rec.runId, rec.leaseEpoch, {
        from: 'queued',
        to: 'failed',
        events: [runFailedEvent('run target unavailable')],
      });
    } catch (err) {
      const code = (
        err as {
          code?: string;
        }
      ).code;
      if (code === 'already_resumed' || code === 'lease_stale') {
        return null;
      }
      throw err;
    }
  }
  async function resolveTarget(rec: RunRecord): Promise<RunTarget | null> {
    try {
      return await deps.targets.resolve(rec.threadId, rec.runId);
    } catch {
      return null;
    }
  }
  async function tryClaim(runId: string): Promise<void> {
    if (executing.has(runId)) {
      return;
    }
    const rec = await deps.lifecycle.get(runId);
    if (rec === null || rec.status !== 'queued') {
      return;
    }
    const target = await resolveTarget(rec);
    if (target === null) {
      const failed = await failUnavailable(rec);
      if (failed !== null) {
        finishWith(failed);
      }
      return;
    }
    const claimed = await deps.lifecycle.claim(runId, deps.instanceId, leaseTtl);
    if (claimed === null) {
      return;
    }
    executing.add(runId);
    const run = (): Promise<void> => deps.engine.execute(runId, target);
    const execution = deps.withScope !== undefined ? deps.withScope(target, run) : run();
    void execution
      .catch(() => {})
      .finally(() => {
        executing.delete(runId);
        void Promise.resolve()
          .then(() => deps.lifecycle.get(runId))
          .then((record) => {
            if (record !== null) {
              finishWith(record);
            }
          })
          .catch(() => {});
        requestSweep();
      });
  }
  function requestSweep(): void {
    if (stopped) {
      return;
    }
    if (sweeping) {
      kickRequested = true;
      return;
    }
    void sweep().catch(() => undefined);
  }
  async function sweep(): Promise<void> {
    if (stopped || sweeping) {
      return;
    }
    sweeping = true;
    try {
      await deps.onSweep?.();
      await reapStaleRunning();
      const claimable = await deps.lifecycle.listClaimable({ limit: DEFAULT_CLAIMABLE_LIMIT });
      for (const rec of claimable) {
        if (stopped) {
          return;
        }
        await tryClaim(rec.runId);
      }
    } finally {
      sweeping = false;
      if (kickRequested && !stopped) {
        kickRequested = false;
        void sweep().catch(() => undefined);
      }
    }
  }
  const CHILD_REAP_MESSAGE = 'parent run reaped';
  const RESUME_EVENT = {
    type: 'run.resumed',
    message: 'local executor lost its lease; run requeued',
  } as const;
  async function failChildrenOf(parentRunId: string, message: string): Promise<void> {
    const children = await deps.lifecycle.childrenByParent(parentRunId).catch(() => []);
    for (const child of children) {
      if (!RUN_NON_TERMINAL.includes(child.status)) {
        continue;
      }
      await deps.lifecycle
        .transition(child.runId, child.leaseEpoch, {
          from: child.status,
          to: 'failed',
          interruptId: null,
          waitFireAt: null,
          events: [runFailedEvent(message)],
        })
        .catch(() => undefined);
    }
  }
  async function requeueLocal(rec: RunRecord): Promise<void> {
    try {
      await deps.lifecycle.transition(rec.runId, rec.leaseEpoch, {
        from: 'running',
        to: 'queued',
        advanceAttempt: true,
        interruptId: null,
        waitFireAt: null,
        events: [RESUME_EVENT],
      });
    } catch {
      return;
    }
    await failChildrenOf(rec.runId, 'parent run resumed');
  }
  async function reapStaleRunning(): Promise<void> {
    const stale = await deps.lifecycle.listStaleRunning({ limit: DEFAULT_CLAIMABLE_LIMIT });
    for (const rec of stale) {
      if (stopped) {
        return;
      }
      if (deps.engine.isActive(rec.runId)) {
        continue;
      }
      if ((await Promise.resolve(deps.shouldReap?.(rec))) === false) {
        continue;
      }
      if (rec.leaseInstanceId === deps.instanceId) {
        await requeueLocal(rec);
        continue;
      }
      try {
        const failed = await deps.lifecycle.transition(rec.runId, rec.leaseEpoch, {
          from: 'running',
          to: 'failed',
          events: [runFailedEvent('orphaned run: lease expired without completion')],
        });
        finishWith(failed);
        await failChildrenOf(rec.runId, CHILD_REAP_MESSAGE);
      } catch {
        // lost the race with a live executor re-claiming the run — leave it alone
      }
    }
  }
  timer = setInterval(() => {
    void sweep().catch(() => undefined);
  }, sweepMs);
  return {
    kick() {
      requestSweep();
    },
    halt() {
      stopped = true;
      kickRequested = false;
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    },
    stop() {
      this.halt();
      deps.engine.stop();
    },
  };
}
