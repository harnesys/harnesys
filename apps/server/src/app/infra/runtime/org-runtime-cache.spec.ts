import { expect, test } from 'bun:test';
import type { OrgRuntime } from './org-runtime.types.ts';
import {
  closeRuntime,
  drainRuntimes,
  type OrgRuntimeCache,
  releaseRuntime,
  runtimeUseOf,
  snapshotRuntime,
} from './org-runtime-cache.ts';

function runtimeOf(onClose: () => void): OrgRuntime {
  return {
    closeWhenIdle: async () => onClose(),
    close: async () => onClose(),
  } as OrgRuntime;
}

function drainingRuntimeOf(onClosedIdle: () => void, idle: Promise<void>): OrgRuntime {
  return {
    closeWhenIdle: async () => {
      await idle;
      onClosedIdle();
    },
  } as OrgRuntime;
}

test('drainRuntimes awaits every runtime close', async () => {
  const cache: OrgRuntimeCache = new Map();
  const closed: string[] = [];
  cache.set('org-a', {
    promise: Promise.resolve(runtimeOf(() => closed.push('a'))),
    revision: 0,
    draining: null,
  });
  cache.set('org-b', {
    promise: Promise.resolve(runtimeOf(() => closed.push('b'))),
    revision: 0,
    draining: null,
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
    revision: 0,
    draining: null,
  });
  cache.set('org-b', {
    promise: Promise.resolve(runtimeOf(() => closed.push('b'))),
    revision: 0,
    draining: null,
  });

  await drainRuntimes(cache);

  expect(closed).toEqual(['b']);
  expect(cache.size).toBe(0);
});

test('releaseRuntime marks the entry draining without waiting for the run', async () => {
  let finishRun = (): void => {};
  const idle = new Promise<void>((resolve) => {
    finishRun = resolve;
  });
  const closed: string[] = [];
  const cache: OrgRuntimeCache = new Map();
  cache.set('org-a', {
    promise: Promise.resolve(drainingRuntimeOf(() => closed.push('a'), idle)),
    revision: 0,
    draining: null,
  });

  await releaseRuntime(cache, 'org-a');
  expect(closed).toEqual([]);
  expect(cache.size).toBe(1);
  const use = runtimeUseOf(cache, 'org-a', 0);
  expect(use?.kind).toBe('draining');

  finishRun();
  if (use?.kind === 'draining') {
    await use.done;
  }
  expect(closed).toEqual(['a']);
  expect(cache.size).toBe(0);
});

test('releaseRuntime runs onDrained only after the draining runtime closes', async () => {
  let finishRun = (): void => {};
  const idle = new Promise<void>((resolve) => {
    finishRun = resolve;
  });
  const closed: string[] = [];
  const cache: OrgRuntimeCache = new Map();
  cache.set('org-a', {
    promise: Promise.resolve(drainingRuntimeOf(() => closed.push('a'), idle)),
    revision: 0,
    draining: null,
  });
  let drained = 0;

  await releaseRuntime(cache, 'org-a', { onDrained: () => (drained += 1) });
  await Promise.resolve();
  expect(drained).toBe(0);
  expect(closed).toEqual([]);

  finishRun();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(closed).toEqual(['a']);
  expect(drained).toBe(1);
  expect(cache.size).toBe(0);
});

test('snapshotRuntime returns a draining runtime without waiting for the drain', async () => {
  let finishRun = (): void => {};
  const idle = new Promise<void>((resolve) => {
    finishRun = resolve;
  });
  const closed: string[] = [];
  const runtime = drainingRuntimeOf(() => closed.push('a'), idle);
  const cache: OrgRuntimeCache = new Map();
  cache.set('org-a', { promise: Promise.resolve(runtime), revision: 0, draining: null });

  await releaseRuntime(cache, 'org-a');
  expect(await snapshotRuntime(cache, 'org-a')).toBe(runtime);
  expect(closed).toEqual([]);

  finishRun();
  const use = runtimeUseOf(cache, 'org-a', 0);
  if (use?.kind === 'draining') {
    await use.done;
  }
  expect(closed).toEqual(['a']);
});

test('closeRuntime awaits an existing drain instead of disposing twice', async () => {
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
  cache.set('org-a', { promise: Promise.resolve(runtime), revision: 0, draining: null });

  await releaseRuntime(cache, 'org-a');
  let closed = false;
  const teardown = closeRuntime(cache, 'org-a').then(() => {
    closed = true;
  });
  await Promise.resolve();
  expect(closed).toBe(false);

  finishRun();
  await teardown;
  expect(idleCloses).toEqual(['a']);
  expect(hardCloses).toEqual([]);
  expect(cache.size).toBe(0);
});

test('invalidation leaves a runtime open until its run ends', async () => {
  let finishRun = (): void => {};
  const idle = new Promise<void>((resolve) => {
    finishRun = resolve;
  });
  const hardCloses: string[] = [];
  const runtime = {
    closeWhenIdle: async () => {
      await idle;
    },
    close: async () => {
      hardCloses.push('a');
    },
  } as OrgRuntime;
  const cache: OrgRuntimeCache = new Map();
  cache.set('org-a', { promise: Promise.resolve(runtime), revision: 0, draining: null });

  await releaseRuntime(cache, 'org-a');
  const use = runtimeUseOf(cache, 'org-a', 0);
  expect(use?.kind).toBe('draining');
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(hardCloses).toEqual([]);
  expect(cache.size).toBe(1);

  finishRun();
  if (use?.kind === 'draining') {
    await use.done;
  }
  expect(hardCloses).toEqual([]);
  expect(cache.size).toBe(0);
});

test('a draining entry that never goes idle is force-closed after the grace', async () => {
  const hardCloses: string[] = [];
  const runtime = {
    closeWhenIdle: () => new Promise<void>(() => {}),
    close: async () => {
      hardCloses.push('a');
    },
  } as OrgRuntime;
  const cache: OrgRuntimeCache = new Map();
  cache.set('org-a', { promise: Promise.resolve(runtime), revision: 0, draining: null });

  await releaseRuntime(cache, 'org-a');
  await closeRuntime(cache, 'org-a', 10);

  expect(hardCloses).toEqual(['a']);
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
  cache.set('org-a', { promise: Promise.resolve(runtime), revision: 0, draining: null });

  const closing = closeRuntime(cache, 'org-a', 10);
  await Promise.resolve();
  expect(hardCloses).toEqual([]);
  await closing;

  expect(hardCloses).toEqual(['a']);
  expect(cache.size).toBe(0);
});

test('a lookup during drain waits for the old runtime instead of reporting a new one', async () => {
  let finishRun = (): void => {};
  const idle = new Promise<void>((resolve) => {
    finishRun = resolve;
  });
  const cache: OrgRuntimeCache = new Map();
  cache.set('org-a', {
    promise: Promise.resolve(drainingRuntimeOf(() => {}, idle)),
    revision: 0,
    draining: null,
  });

  await releaseRuntime(cache, 'org-a');
  let resolved = false;
  const lookup = runtimeUseOf(cache, 'org-a', 0);
  const wait = (lookup?.kind === 'draining' ? lookup.done : Promise.resolve()).then(() => {
    resolved = true;
  });
  await Promise.resolve();
  expect(resolved).toBe(false);

  finishRun();
  await wait;
  expect(resolved).toBe(true);
  expect(cache.size).toBe(0);
});
