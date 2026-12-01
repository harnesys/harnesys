import { expect, test } from 'bun:test';
import type { OrgRuntime } from './org-runtime.types.ts';
import { drainRuntimes, type OrgRuntimeCache } from './org-runtime-cache.ts';

function runtimeOf(onClose: () => void): OrgRuntime {
  return { close: async () => onClose() } as OrgRuntime;
}

test('drainRuntimes awaits every runtime close', async () => {
  const cache: OrgRuntimeCache = new Map();
  const closed: string[] = [];
  cache.set('org-a', { promise: Promise.resolve(runtimeOf(() => closed.push('a'))), revision: 0 });
  cache.set('org-b', { promise: Promise.resolve(runtimeOf(() => closed.push('b'))), revision: 0 });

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
  });
  cache.set('org-b', { promise: Promise.resolve(runtimeOf(() => closed.push('b'))), revision: 0 });

  await drainRuntimes(cache);

  expect(closed).toEqual(['b']);
  expect(cache.size).toBe(0);
});
