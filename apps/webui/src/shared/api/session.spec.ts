import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  clearAccess,
  getAccess,
  getLastRefreshOutcome,
  hasStoredRefresh,
  sessionLogin,
  sessionLogout,
  sessionRefresh,
  subscribeSessionDead,
  subscribeSessionReset,
} from './session';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

function stubFetch(handler: () => Promise<Response>): typeof fetch {
  return Object.assign(handler, { preconnect: () => undefined });
}

describe('sessionRefresh resilience and lifecycle notifications', () => {
  const originalFetch = globalThis.fetch;
  const originalLocalStorage = globalThis.localStorage;
  let storage: Storage;

  beforeEach(() => {
    storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
      writable: true,
    });
    clearAccess();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    Object.defineProperty(globalThis, 'localStorage', {
      value: originalLocalStorage,
      configurable: true,
      writable: true,
    });
    clearAccess();
  });

  test('preserves stored refresh token and does not fire sessionDead on network failure', async () => {
    storage.setItem('harnesys.refresh', 'stored-refresh-token');
    let deadCount = 0;
    const unsub = subscribeSessionDead(() => {
      deadCount += 1;
    });
    globalThis.fetch = stubFetch(() => Promise.reject(new TypeError('Failed to fetch')));

    try {
      const ok = await sessionRefresh();
      expect(ok).toBe(false);
      expect(deadCount).toBe(0);
      expect(hasStoredRefresh()).toBe(true);
      expect(storage.getItem('harnesys.refresh')).toBe('stored-refresh-token');
      expect(getLastRefreshOutcome()).toBe('transient');
    } finally {
      unsub();
    }
  });

  test('preserves stored refresh token on 5xx and 429 responses', async () => {
    for (const status of [500, 502, 503, 429]) {
      storage.setItem('harnesys.refresh', 'stored-refresh-token');
      let deadCount = 0;
      const unsub = subscribeSessionDead(() => {
        deadCount += 1;
      });
      globalThis.fetch = stubFetch(() => Promise.resolve(new Response('unavailable', { status })));

      try {
        const ok = await sessionRefresh();
        expect(ok).toBe(false);
        expect(deadCount).toBe(0);
        expect(storage.getItem('harnesys.refresh')).toBe('stored-refresh-token');
        expect(getLastRefreshOutcome()).toBe('transient');
      } finally {
        unsub();
      }
    }
  });

  test('clears stored refresh token and notifies sessionDead on 401 and 403', async () => {
    for (const status of [401, 403]) {
      storage.setItem('harnesys.refresh', 'stored-refresh-token');
      let deadCount = 0;
      const unsub = subscribeSessionDead(() => {
        deadCount += 1;
      });
      globalThis.fetch = stubFetch(() => Promise.resolve(new Response('unauthorized', { status })));

      try {
        const ok = await sessionRefresh();
        expect(ok).toBe(false);
        expect(deadCount).toBe(1);
        expect(hasStoredRefresh()).toBe(false);
        expect(storage.getItem('harnesys.refresh')).toBeNull();
        expect(getLastRefreshOutcome()).toBe('rejected');
      } finally {
        unsub();
      }
    }
  });

  test('rotates tokens on 200 refresh and notifies reset on sessionLogin / dead on sessionLogout', async () => {
    let resetCount = 0;
    let deadCount = 0;
    const unsubReset = subscribeSessionReset(() => {
      resetCount += 1;
    });
    const unsubDead = subscribeSessionDead(() => {
      deadCount += 1;
    });

    try {
      globalThis.fetch = stubFetch(() =>
        Promise.resolve(
          new Response(JSON.stringify({ accessToken: 'access-1', refreshToken: 'refresh-1' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        ),
      );

      await sessionLogin('alice', 'secret');
      expect(getAccess()).toBe('access-1');
      expect(storage.getItem('harnesys.refresh')).toBe('refresh-1');
      expect(resetCount).toBe(1);

      globalThis.fetch = stubFetch(() =>
        Promise.resolve(
          new Response(JSON.stringify({ accessToken: 'access-2', refreshToken: 'refresh-2' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        ),
      );

      const refreshed = await sessionRefresh();
      expect(refreshed).toBe(true);
      expect(getAccess()).toBe('access-2');
      expect(storage.getItem('harnesys.refresh')).toBe('refresh-2');
      expect(getLastRefreshOutcome()).toBe('ok');
      expect(resetCount).toBe(1);

      globalThis.fetch = stubFetch(() => Promise.resolve(new Response(null, { status: 204 })));
      await sessionLogout();
      expect(getAccess()).toBeNull();
      expect(storage.getItem('harnesys.refresh')).toBeNull();
      expect(deadCount).toBe(1);
    } finally {
      unsubReset();
      unsubDead();
    }
  });
});
