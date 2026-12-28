import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  clearAccess,
  getAccess,
  getLastRefreshOutcome,
  hasStoredRefresh,
  sessionAcceptInvite,
  sessionLogin,
  sessionLogout,
  sessionOwnerInit,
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

function urlOf(input: string | URL | Request): string {
  if (typeof input === 'string') {
    return input;
  }
  return input instanceof URL ? input.href : input.url;
}

function stubFetch(handler: (url: string, init?: RequestInit) => Promise<Response>): {
  fetch: typeof fetch;
  calls: Array<{ url: string; init?: RequestInit }>;
} {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fn = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = urlOf(input);
    calls.push({ url, init });
    return handler(url, init);
  };
  return { fetch: Object.assign(fn, { preconnect: () => undefined }), calls };
}

describe('Tauri desktop mode preserves /api/session/* bearer/header flow', () => {
  const originalFetch = globalThis.fetch;
  const originalLocalStorage = globalThis.localStorage;
  const originalWindow = globalThis.window;
  let storage: Storage;

  beforeEach(() => {
    storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'window', {
      value: { __TAURI_INTERNALS__: { metadata: { currentWindow: { label: 'main' } } } },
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
    Object.defineProperty(globalThis, 'window', {
      value: originalWindow,
      configurable: true,
      writable: true,
    });
    clearAccess();
  });

  test('preserves stored refresh token and does not fire sessionDead on network, 5xx, or 429 failures', async () => {
    storage.setItem('harnesys.refresh', 'stored-refresh-token');
    let deadCount = 0;
    const unsub = subscribeSessionDead(() => {
      deadCount += 1;
    });

    try {
      globalThis.fetch = stubFetch(() => Promise.reject(new TypeError('Failed to fetch'))).fetch;
      expect(await sessionRefresh()).toBe(false);
      expect(deadCount).toBe(0);
      expect(hasStoredRefresh()).toBe(true);
      expect(storage.getItem('harnesys.refresh')).toBe('stored-refresh-token');
      expect(getLastRefreshOutcome()).toBe('transient');

      for (const status of [500, 502, 503, 429]) {
        globalThis.fetch = stubFetch(async () => new Response('unavailable', { status })).fetch;
        expect(await sessionRefresh()).toBe(false);
        expect(deadCount).toBe(0);
        expect(storage.getItem('harnesys.refresh')).toBe('stored-refresh-token');
        expect(getLastRefreshOutcome()).toBe('transient');
      }
    } finally {
      unsub();
    }
  });

  test('clears stored refresh token and notifies sessionDead on 401 and 403', async () => {
    for (const status of [401, 403]) {
      storage.setItem('harnesys.refresh', 'stored-refresh-token');
      let deadCount = 0;
      const unsub = subscribeSessionDead(() => {
        deadCount += 1;
      });
      globalThis.fetch = stubFetch(async () => new Response('unauthorized', { status })).fetch;

      try {
        expect(await sessionRefresh()).toBe(false);
        expect(deadCount).toBe(1);
        expect(hasStoredRefresh()).toBe(false);
        expect(storage.getItem('harnesys.refresh')).toBeNull();
        expect(getLastRefreshOutcome()).toBe('rejected');
      } finally {
        unsub();
      }
    }
  });

  test('login, refresh, logout, ownerInit, and acceptInvite continue using /api/session/* and /api/invites/accept', async () => {
    let resetCount = 0;
    let deadCount = 0;
    const unsubReset = subscribeSessionReset(() => {
      resetCount += 1;
    });
    const unsubDead = subscribeSessionDead(() => {
      deadCount += 1;
    });

    try {
      const loginStub = stubFetch(
        async () =>
          new Response(JSON.stringify({ accessToken: 'access-1', refreshToken: 'refresh-1' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
      );
      globalThis.fetch = loginStub.fetch;
      await sessionLogin('alice', 'secret');
      expect(loginStub.calls[0]?.url).toEndWith('/api/session/login');
      expect(getAccess()).toBe('access-1');
      expect(storage.getItem('harnesys.refresh')).toBe('refresh-1');
      expect(resetCount).toBe(1);

      const refreshStub = stubFetch(
        async () =>
          new Response(JSON.stringify({ accessToken: 'access-2', refreshToken: 'refresh-2' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
      );
      globalThis.fetch = refreshStub.fetch;
      expect(await sessionRefresh()).toBe(true);
      expect(refreshStub.calls[0]?.url).toEndWith('/api/session/refresh');
      expect(new Headers(refreshStub.calls[0]?.init?.headers).get('x-refresh-token')).toBe(
        'refresh-1',
      );
      expect(getAccess()).toBe('access-2');
      expect(storage.getItem('harnesys.refresh')).toBe('refresh-2');

      const logoutStub = stubFetch(async () => new Response(null, { status: 204 }));
      globalThis.fetch = logoutStub.fetch;
      await sessionLogout();
      expect(logoutStub.calls[0]?.url).toEndWith('/api/session/logout');
      expect(new Headers(logoutStub.calls[0]?.init?.headers).get('x-refresh-token')).toBe(
        'refresh-2',
      );
      expect(getAccess()).toBeNull();
      expect(storage.getItem('harnesys.refresh')).toBeNull();
      expect(deadCount).toBe(1);

      const ownerStub = stubFetch(
        async () =>
          new Response(JSON.stringify({ userId: 'u-1' }), {
            status: 201,
            headers: { 'Content-Type': 'application/json' },
          }),
      );
      globalThis.fetch = ownerStub.fetch;
      await sessionOwnerInit({ login: 'owner', name: 'Owner', password: 'secret' });
      expect(ownerStub.calls[0]?.url).toEndWith('/api/session/owner/init');

      const inviteStub = stubFetch(async (url) => {
        if (url.endsWith('/api/invites/accept')) {
          return new Response(JSON.stringify({ userId: 'u-2', orgId: 'org-2' }), {
            status: 201,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({ accessToken: 'invite-acc', refreshToken: 'invite-ref' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      });
      globalThis.fetch = inviteStub.fetch;
      const accepted = await sessionAcceptInvite({
        code: 'c-1',
        login: 'bob',
        password: 'bob-password',
      });
      expect(accepted).toEqual({ userId: 'u-2', orgId: 'org-2' });
      expect(inviteStub.calls.map((c) => new URL(c.url).pathname)).toEqual([
        '/api/invites/accept',
        '/api/session/login',
      ]);
      expect(storage.getItem('harnesys.refresh')).toBe('invite-ref');
    } finally {
      unsubReset();
      unsubDead();
    }
  });
});
