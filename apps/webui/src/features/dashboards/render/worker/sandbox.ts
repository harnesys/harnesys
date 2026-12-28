/**
 * Network and storage globals locked down inside the dashboard transform worker.
 * `Worker`, `SharedWorker`, `caches`, and `indexedDB` are locked when present on
 * the target global object so user transform code cannot spawn nested workers or
 * reach browser storage/cache APIs.
 */
export const LOCKED_NETWORK_GLOBALS = [
  'fetch',
  'XMLHttpRequest',
  'WebSocket',
  'EventSource',
  'importScripts',
  'BroadcastChannel',
  'Worker',
  'SharedWorker',
  'caches',
  'indexedDB',
  'postMessage',
] as const;

const OPTIONAL_WHEN_ABSENT = new Set<string>(['Worker', 'SharedWorker', 'caches', 'indexedDB']);

export function blockedGlobal(name: string): () => never {
  function fail(): never {
    throw new Error(`${name} is not available in widget transform code; use bridge instead`);
  }
  return new Proxy(fail, {
    apply: () => fail(),
    construct: () => fail(),
    get: () => fail(),
  });
}

/**
 * Replaces every restricted global on each target with a non-writable,
 * non-configurable throwing proxy. Calling once at worker module init prevents
 * user transform code from reaching network, nested worker, cache, storage, or
 * raw messaging primitives.
 */
export function lockNetworkGlobals(targets: Iterable<object>): void {
  const uniqueTargets = new Set<object>(targets);
  for (const name of LOCKED_NETWORK_GLOBALS) {
    for (const target of uniqueTargets) {
      if (OPTIONAL_WHEN_ABSENT.has(name) && !(name in target)) {
        continue;
      }
      if (Object.getOwnPropertyDescriptor(target, name)?.configurable === false) {
        continue;
      }
      Object.defineProperty(target, name, {
        value: blockedGlobal(name),
        writable: false,
        configurable: false,
      });
    }
  }
}
