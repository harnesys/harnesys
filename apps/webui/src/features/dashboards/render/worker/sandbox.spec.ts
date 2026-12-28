import { describe, expect, test } from 'bun:test';
import { executeTransformOurApi } from './bridge';
import { LOCKED_NETWORK_GLOBALS, lockNetworkGlobals } from './sandbox';

describe('dashboard transform worker sandbox', () => {
  test('locks fetch, nested workers, caches, indexedDB, and postMessage as non-writable and non-configurable', () => {
    const scope: Record<string, unknown> = {
      fetch: () => Promise.resolve(null),
      XMLHttpRequest: class {},
      WebSocket: class {},
      EventSource: class {},
      importScripts: () => undefined,
      BroadcastChannel: class {},
      Worker: class {},
      SharedWorker: class {},
      caches: { open: () => Promise.resolve(null) },
      indexedDB: { open: () => null },
      postMessage: () => undefined,
    };

    lockNetworkGlobals([scope]);

    for (const name of LOCKED_NETWORK_GLOBALS) {
      const desc = Object.getOwnPropertyDescriptor(scope, name);
      expect(desc?.writable).toBe(false);
      expect(desc?.configurable).toBe(false);
    }

    expect(() => (scope.fetch as () => void)()).toThrow('fetch is not available');
    expect(() => new (scope.Worker as new (url: string) => unknown)('x.js')).toThrow(
      'Worker is not available',
    );
    expect(() => new (scope.SharedWorker as new (url: string) => unknown)('x.js')).toThrow(
      'SharedWorker is not available',
    );
    expect(() => (scope.caches as { open: (k: string) => void }).open('a')).toThrow(
      'caches is not available',
    );
    expect(() => (scope.indexedDB as { open: (k: string) => void }).open('a')).toThrow(
      'indexedDB is not available',
    );
    expect(() => (scope.postMessage as (m: unknown) => void)({ kind: 'rpc' })).toThrow(
      'postMessage is not available',
    );
  });

  test('skips optional Worker/SharedWorker/caches/indexedDB when absent from global target', () => {
    const scope: Record<string, unknown> = {
      fetch: () => Promise.resolve(null),
      postMessage: () => undefined,
    };

    lockNetworkGlobals([scope]);

    expect('Worker' in scope).toBe(false);
    expect('SharedWorker' in scope).toBe(false);
    expect('caches' in scope).toBe(false);
    expect('indexedDB' in scope).toBe(false);
    expect('fetch' in scope).toBe(true);
    expect('postMessage' in scope).toBe(true);
  });
  test('real transform.worker locks globals while still posting run-result via private postToMain', async () => {
    const worker = new Worker(new URL('./transform.worker.ts', import.meta.url), {
      type: 'module',
    });
    const runCode = (id: number, code: string) =>
      new Promise<Record<string, unknown>>((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error('Worker timed out'));
        }, 5000);
        const onMessage = (event: MessageEvent<Record<string, unknown>>) => {
          if (event.data.kind === 'run-result' && event.data.id === id) {
            clearTimeout(timer);
            worker.removeEventListener('message', onMessage);
            resolve(event.data);
          }
        };
        worker.addEventListener('message', onMessage);
        worker.postMessage({
          kind: 'run',
          id,
          code,
          sources: { items: [1, 2, 3] },
          config: {},
        });
      });

    try {
      const okRes = await runCode(1, 'return sources.items.length;');
      expect(okRes).toMatchObject({
        kind: 'run-result',
        id: 1,
        ok: true,
        resultKind: 'data',
        data: 3,
      });

      const workerEscape = await runCode(2, 'return new Worker("data:text/javascript,");');
      expect(workerEscape.ok).toBe(false);
      expect(String(workerEscape.message)).toContain('Worker is not available');

      const globalWorkerEscape = await runCode(
        3,
        'return new globalThis.Worker("data:text/javascript,");',
      );
      expect(globalWorkerEscape.ok).toBe(false);
      expect(String(globalWorkerEscape.message)).toContain('Worker is not available');

      const postEscape = await runCode(4, 'return self.postMessage({ kind: "rpc" });');
      expect(postEscape.ok).toBe(false);
      expect(String(postEscape.message)).toContain('postMessage is not available');
    } finally {
      worker.terminate();
    }
  });
});

describe('transform bridge rpc-our-api read-only guard', () => {
  test('permits GET requests (default or explicit) and strips body', async () => {
    const calls: Array<Record<string, unknown>> = [];
    const fakeRequest = async (input: {
      orgId: string;
      path: string;
      method?: string;
      query?: Record<string, string>;
      body?: unknown;
    }) => {
      calls.push(input);
      return { ok: true };
    };

    await expect(
      executeTransformOurApi(
        { orgId: 'org-1', path: '/orgs/org-1/issues', init: { query: { state: 'open' } } },
        fakeRequest,
      ),
    ).resolves.toEqual({ ok: true });

    await expect(
      executeTransformOurApi(
        {
          orgId: 'org-1',
          path: '/orgs/org-1/issues',
          init: { method: 'get', body: { ignored: true } },
        },
        fakeRequest,
      ),
    ).resolves.toEqual({ ok: true });

    expect(calls).toEqual([
      {
        orgId: 'org-1',
        path: '/orgs/org-1/issues',
        method: 'GET',
        query: { state: 'open' },
      },
      {
        orgId: 'org-1',
        path: '/orgs/org-1/issues',
        method: 'GET',
        query: undefined,
      },
    ]);
  });

  test('rejects POST, PUT, PATCH, and DELETE methods without invoking orgApiRequest', async () => {
    let called = false;
    const fakeRequest = async () => {
      called = true;
      return {};
    };

    for (const method of ['POST', 'post', 'PUT', 'PATCH', 'DELETE']) {
      await expect(
        executeTransformOurApi(
          { orgId: 'org-1', path: '/orgs/org-1/issues', init: { method, body: { a: 1 } } },
          fakeRequest,
        ),
      ).rejects.toThrow('only permits GET requests');
    }

    expect(called).toBe(false);
  });
});
