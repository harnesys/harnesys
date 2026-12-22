import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { registerOrgTeardownHook } from '../org-sqlite/org-sqlite-session.ts';
import type { OrgRuntime } from './org-runtime.types.ts';

export interface OrgRuntimeEntry {
  promise: Promise<OrgRuntime>;
  revision: number;
  draining: Promise<void> | null;
}

export type OrgRuntimeCache = Map<string, OrgRuntimeEntry>;

export type OrgRuntimeUse =
  | { kind: 'ready'; runtime: Promise<OrgRuntime> }
  | { kind: 'draining'; done: Promise<void> };

/** Idle grace before teardown force-closes the runtime. */
export const RUNTIME_TEARDOWN_GRACE_MS = 30_000;

/**
 * Resolves how an org runtime may be used at the requested pack revision.
 * A stale or draining entry is closed when idle; callers wait for that drain
 * instead of opening a second runtime alongside the one that is finishing.
 */
export function runtimeUseOf(
  cache: OrgRuntimeCache,
  orgId: string,
  revision: number,
): OrgRuntimeUse | undefined {
  const entry = cache.get(orgId);
  if (entry === undefined) {
    return undefined;
  }
  if (entry.revision === revision) {
    return entry.draining === null
      ? { kind: 'ready', runtime: entry.promise }
      : { kind: 'draining', done: entry.draining };
  }
  return { kind: 'draining', done: drainRuntime(cache, orgId, entry) };
}

export function storeRuntime(
  cache: OrgRuntimeCache,
  orgId: string,
  promise: Promise<OrgRuntime>,
  revision: number,
): void {
  const entry: OrgRuntimeEntry = { promise, revision, draining: null };
  cache.set(orgId, entry);
  promise.catch(() => {
    if (cache.get(orgId) === entry) {
      cache.delete(orgId);
    }
  });
}

/**
 * Moves the active entry into draining and returns immediately. The runtime
 * stays open until its active runs finish; it is never force-closed, so an
 * invalidation cannot interrupt a run. New lookups wait for that drain.
 */
export function releaseRuntime(
  cache: OrgRuntimeCache,
  orgId: string,
  options?: { onDrained?: () => void },
): Promise<void> {
  const entry = cache.get(orgId);
  if (entry !== undefined) {
    const draining = drainRuntime(cache, orgId, entry);
    if (options?.onDrained !== undefined) {
      const onDrained = options.onDrained;
      void draining.then(onDrained, onDrained);
    }
  }
  return Promise.resolve();
}

/** Read-only view of the current runtime, including one that is draining. */
export async function snapshotRuntime(
  cache: OrgRuntimeCache,
  orgId: string,
): Promise<OrgRuntime | undefined> {
  const entry = cache.get(orgId);
  if (entry === undefined) {
    return undefined;
  }
  return entry.promise.catch(() => undefined);
}

/**
 * Teardown contract: wait for runs to go idle for at most the grace period,
 * then force-close. If the entry is already draining, its drain is awaited
 * with the same grace before forcing; dispose stays idempotent either way.
 */
export async function closeRuntime(
  cache: OrgRuntimeCache,
  orgId: string,
  graceMs: number = RUNTIME_TEARDOWN_GRACE_MS,
): Promise<void> {
  const entry = cache.get(orgId);
  if (entry === undefined) {
    return;
  }
  cache.delete(orgId);
  const runtime = await entry.promise.catch(() => undefined);
  if (runtime === undefined) {
    return;
  }
  const drain = entry.draining ?? drainRuntime(cache, orgId, entry);
  await settleWithinGrace(drain, runtime, graceMs);
}

export async function drainRuntimes(
  cache: OrgRuntimeCache,
  graceMs: number = RUNTIME_TEARDOWN_GRACE_MS,
): Promise<void> {
  await Promise.all([...cache.keys()].map((orgId) => closeRuntime(cache, orgId, graceMs)));
}

export function registerRuntimeTeardown(layout: HostFsLayoutPort, cache: OrgRuntimeCache): void {
  registerOrgTeardownHook(layout, { drain: (orgId) => closeRuntime(cache, orgId) });
}

function drainRuntime(
  cache: OrgRuntimeCache,
  orgId: string,
  entry: OrgRuntimeEntry,
): Promise<void> {
  if (entry.draining !== null) {
    return entry.draining;
  }
  entry.draining = entry.promise
    .then((runtime) => runtime.closeWhenIdle())
    .catch(() => {})
    .finally(() => {
      if (cache.get(orgId) === entry) {
        cache.delete(orgId);
      }
    });
  return entry.draining;
}

async function settleWithinGrace(
  drain: Promise<void>,
  runtime: OrgRuntime,
  graceMs: number,
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(true), graceMs);
  });
  const timedOut = await Promise.race([drain.then(() => false), timeout]);
  if (timer !== undefined) {
    clearTimeout(timer);
  }
  if (timedOut) {
    await runtime.close();
  }
}
