import { expect, test } from 'bun:test';
import type { OrgRuntime } from './org-runtime.types.ts';
import {
  cachedRuntimeOf,
  closeRuntime,
  drainRuntimes,
  type OrgRuntimeCache,
  readyRuntimeOf,
  snapshotRuntime,
  storeRuntime,
} from './org-runtime-cache.ts';

function runtimeOf(onClose: () => void): OrgRuntime {
  return {
    closeWhenIdle: async () => onClose(),
    close: async () => onClose(),
  } as OrgRuntime;
}

test('drainRuntimes awaits every runtime close', async () => {
  const cache: OrgRuntimeCache = new Map();
  const closed: string[] = [];
  cache.set('org-a', {
    promise: Promise.resolve(runtimeOf(() => closed.push('a'))),
    closing: null,
  });
  cache.set('org-b', {
    promise: Promise.resolve(runtimeOf(() => closed.push('b'))),
    closing: null,
  });

  await drainRuntimes(cache);

  expect(closed.sort()).toEqual(['a', 'b']);
  expect(cache.size).toBe(0);
});

test('drainRuntimes does not reject when one runtime fails to open', async () => {
  const cache: OrgRuntimeCache = new Map();
  const closed: string[] = [];
  cache.set('org-a', {
    promise: Promise.reject(new Error('open failed')),
    closing: null,
  });
  cache.set('org-b', {
    promise: Promise.resolve(runtimeOf(() => closed.push('b'))),
    closing: null,
  });

  await drainRuntimes(cache);

  expect(closed).toEqual(['b']);
  expect(cache.size).toBe(0);
});

test('a stored runtime stays cached and ready without draining', async () => {
  const cache: OrgRuntimeCache = new Map();
  const runtime = runtimeOf(() => {});
  const pending = Promise.resolve(runtime);
  storeRuntime(cache, 'org-a', pending);

  expect(cachedRuntimeOf(cache, 'org-a')).toBe(pending);
  expect(readyRuntimeOf(cache, 'org-a')).toBeUndefined();
  expect(await snapshotRuntime(cache, 'org-a')).toBe(runtime);
  await Promise.resolve();
  expect(readyRuntimeOf(cache, 'org-a')).toBe(runtime);
  expect(cache.size).toBe(1);
});

test('readyRuntimeOf does not wait for an in-flight open', async () => {
  const cache: OrgRuntimeCache = new Map();
  let resolve!: (runtime: OrgRuntime) => void;
  const pending = new Promise<OrgRuntime>((done) => {
    resolve = done;
  });
  storeRuntime(cache, 'org-a', pending);
  expect(readyRuntimeOf(cache, 'org-a')).toBeUndefined();
  expect(cachedRuntimeOf(cache, 'org-a')).toBe(pending);
  const runtime = runtimeOf(() => {});
  resolve(runtime);
  await Promise.resolve();
  expect(readyRuntimeOf(cache, 'org-a')).toBe(runtime);
});

test('a failed open is removed from the cache', async () => {
  const cache: OrgRuntimeCache = new Map();
  const pending = Promise.reject(new Error('open failed'));
  pending.catch(() => {});
  storeRuntime(cache, 'org-a', pending);
  await Promise.resolve();
  await Promise.resolve();
  expect(cache.size).toBe(0);
});

test('closeRuntime waits for closeWhenIdle and disposes once', async () => {
  let finishRun = (): void => {};
  const idle = new Promise<void>((resolve) => {
    finishRun = resolve;
  });
  const idleCloses: string[] = [];
  const hardCloses: string[] = [];
  const runtime = {
    closeWhenIdle: async () => {
      await idle;
      idleCloses.push('a');
    },
    close: async () => {
      hardCloses.push('a');
    },
  } as OrgRuntime;
  const cache: OrgRuntimeCache = new Map();
  cache.set('org-a', { promise: Promise.resolve(runtime), closing: null });

  let closed = false;
  const teardown = closeRuntime(cache, 'org-a').then(() => {
    closed = true;
  });
  const secondClose = closeRuntime(cache, 'org-a');
  await Promise.resolve();
  expect(closed).toBe(false);
  expect(cache.size).toBe(1);
  expect(cachedRuntimeOf(cache, 'org-a')).toBeUndefined();
  expect(readyRuntimeOf(cache, 'org-a')).toBeUndefined();

  finishRun();
  await Promise.all([teardown, secondClose]);
  expect(idleCloses).toEqual(['a']);
  expect(hardCloses).toEqual([]);
  expect(cache.size).toBe(0);
});

test('teardown force-closes an entry that never goes idle after the grace', async () => {
  const hardCloses: string[] = [];
  const runtime = {
    closeWhenIdle: () => new Promise<void>(() => {}),
    close: async () => {
      hardCloses.push('a');
    },
  } as OrgRuntime;
  const cache: OrgRuntimeCache = new Map();
  cache.set('org-a', { promise: Promise.resolve(runtime), closing: null });

  const closing = closeRuntime(cache, 'org-a', 10);
  await Promise.resolve();
  expect(hardCloses).toEqual([]);
  await closing;

  expect(hardCloses).toEqual(['a']);
  expect(cache.size).toBe(0);
});
