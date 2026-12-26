import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { registerOrgTeardownHook } from '../org-sqlite/org-sqlite-session.ts';
import type { OrgRuntime } from './org-runtime.types.ts';

export interface OrgRuntimeEntry {
  promise: Promise<OrgRuntime>;
  runtime?: OrgRuntime;
  closing: Promise<void> | null;
}

export type OrgRuntimeCache = Map<string, OrgRuntimeEntry>;

/** Idle grace before teardown force-closes the runtime. */
export const RUNTIME_TEARDOWN_GRACE_MS = 30_000;

/** Returns the cached runtime promise for an org, including one that is opening. */
export function cachedRuntimeOf(
  cache: OrgRuntimeCache,
  orgId: string,
): Promise<OrgRuntime> | undefined {
  const entry = cache.get(orgId);
  return entry === undefined || entry.closing !== null ? undefined : entry.promise;
}

/** Returns a runtime that has finished opening, without waiting for an in-flight open. */
export function readyRuntimeOf(cache: OrgRuntimeCache, orgId: string): OrgRuntime | undefined {
  const entry = cache.get(orgId);
  return entry === undefined || entry.closing !== null ? undefined : entry.runtime;
}

export function storeRuntime(
  cache: OrgRuntimeCache,
  orgId: string,
  promise: Promise<OrgRuntime>,
): void {
  const entry: OrgRuntimeEntry = { promise, closing: null };
  cache.set(orgId, entry);
  promise.then(
    (runtime) => {
      if (cache.get(orgId) === entry) {
        entry.runtime = runtime;
      }
    },
    () => {
      if (cache.get(orgId) === entry) {
        cache.delete(orgId);
      }
    },
  );
}

/** Read-only view of the current runtime. */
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
 * then force-close. Dispose stays idempotent either way.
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
  entry.closing ??= closeEntry(cache, orgId, entry, graceMs);
  await entry.closing;
}

async function closeEntry(
  cache: OrgRuntimeCache,
  orgId: string,
  entry: OrgRuntimeEntry,
  graceMs: number,
): Promise<void> {
  try {
    const runtime = await entry.promise.catch(() => undefined);
    if (runtime === undefined) {
      return;
    }
    const idle = Promise.resolve()
      .then(() => runtime.closeWhenIdle())
      .catch(() => {});
    await settleWithinGrace(idle, runtime, graceMs);
  } finally {
    if (cache.get(orgId) === entry) {
      cache.delete(orgId);
    }
  }
}

export async function drainRuntimes(
  cache: OrgRuntimeCache,
  graceMs: number = RUNTIME_TEARDOWN_GRACE_MS,
): Promise<void> {
  await Promise.all([...cache.keys()].map((orgId) => closeRuntime(cache, orgId, graceMs)));
}

export function registerRuntimeTeardown(
  layout: HostFsLayoutPort,
  cache: OrgRuntimeCache,
  onOrgClosed?: (orgId: string) => Promise<void> | void,
): void {
  registerOrgTeardownHook(layout, {
    drain: async (orgId) => {
      await closeRuntime(cache, orgId);
      await onOrgClosed?.(orgId);
    },
  });
}

async function settleWithinGrace(
  closing: Promise<void>,
  runtime: OrgRuntime,
  graceMs: number,
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(true), graceMs);
  });
  const timedOut = await Promise.race([closing.then(() => false), timeout]);
  if (timer !== undefined) {
    clearTimeout(timer);
  }
  if (timedOut) {
    await runtime.close();
  }
}
