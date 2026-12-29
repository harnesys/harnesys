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

function setDocumentCookie(cookieString: string): void {
  Object.defineProperty(globalThis, 'document', {
    value: { cookie: cookieString },
    configurable: true,
    writable: true,
  });
}

describe('web browser cookie-session mode (non-Tauri)', () => {
  const originalFetch = globalThis.fetch;
  const originalLocalStorage = globalThis.localStorage;
  const originalDocument = globalThis.document;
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
      value: {},
      configurable: true,
      writable: true,
    });
    setDocumentCookie('');
    clearAccess();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    Object.defineProperty(globalThis, 'localStorage', {
      value: originalLocalStorage,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'document', {
      value: originalDocument,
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

  test('sessionLogin uses /api/session/web/login with credentials:include, scrubs legacy localStorage, and stores accessToken in memory only', async () => {
    storage.setItem('harnesys.refresh', 'legacy-plaintext-refresh');
    let resetCount = 0;
    const unsubReset = subscribeSessionReset(() => {
      resetCount += 1;
    });
    const stub = stubFetch(
      async () =>
        new Response(
          JSON.stringify({
            accessToken: 'web-access-1',
            accessExpiresAt: '2026-12-30T00:00:00Z',
            refreshToken: 'must-not-store',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    );
    globalThis.fetch = stub.fetch;

    try {
      const grant = await sessionLogin('alice', 'secret');
      expect(stub.calls).toHaveLength(1);
      expect(stub.calls[0]?.url).toEndWith('/api/session/web/login');
      expect(stub.calls[0]?.init?.credentials).toBe('include');
      expect(grant).toEqual({
        twoFactorRequired: false,
        accessToken: 'web-access-1',
        accessExpiresAt: '2026-12-30T00:00:00Z',
        refreshToken: null,
      });
      expect(getAccess()).toBe('web-access-1');
      expect(storage.getItem('harnesys.refresh')).toBeNull();
      expect(resetCount).toBe(1);
    } finally {
      unsubReset();
    }
  });

  test('sessionRefresh uses /api/session/web/refresh with credentials:include + X-CSRF-Token and never sends X-Refresh-Token', async () => {
    storage.setItem('harnesys.refresh', 'legacy-token');
    setDocumentCookie('other=1; harnesys.csrf=csrf-token-1');
    const stub = stubFetch(
      async () =>
        new Response(
          JSON.stringify({ accessToken: 'web-access-2', accessExpiresAt: '2026-12-30T00:10:00Z' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    );
    globalThis.fetch = stub.fetch;

    expect(hasStoredRefresh()).toBe(true);
    expect(storage.getItem('harnesys.refresh')).toBeNull();

    const ok = await sessionRefresh();
    expect(ok).toBe(true);
    expect(getAccess()).toBe('web-access-2');
    expect(getLastRefreshOutcome()).toBe('ok');
    expect(storage.getItem('harnesys.refresh')).toBeNull();
    expect(stub.calls).toHaveLength(1);
    expect(stub.calls[0]?.url).toEndWith('/api/session/web/refresh');
    expect(stub.calls[0]?.init?.credentials).toBe('include');
    const headers = new Headers(stub.calls[0]?.init?.headers);
    expect(headers.get('x-csrf-token')).toBe('csrf-token-1');
    expect(headers.get('x-refresh-token')).toBeNull();
  });

  test('sessionRefresh preserves offline retry state on transient network and 5xx/429 errors when CSRF cookie exists', async () => {
    setDocumentCookie('harnesys.csrf=csrf-token-1');
    let deadCount = 0;
    const unsubDead = subscribeSessionDead(() => {
      deadCount += 1;
    });

    try {
      globalThis.fetch = stubFetch(() => Promise.reject(new TypeError('Failed to fetch'))).fetch;
      expect(await sessionRefresh()).toBe(false);
      expect(deadCount).toBe(0);
      expect(hasStoredRefresh()).toBe(true);
      expect(getLastRefreshOutcome()).toBe('transient');

      for (const status of [500, 502, 503, 429]) {
        globalThis.fetch = stubFetch(async () => new Response('unavailable', { status })).fetch;
        expect(await sessionRefresh()).toBe(false);
        expect(deadCount).toBe(0);
        expect(hasStoredRefresh()).toBe(true);
        expect(getLastRefreshOutcome()).toBe('transient');
      }
    } finally {
      unsubDead();
    }
  });

  test('sessionRefresh notifies sessionDead on 401/403 and returns rejected when CSRF cookie is absent', async () => {
    let deadCount = 0;
    const unsubDead = subscribeSessionDead(() => {
      deadCount += 1;
    });

    try {
      const stub = stubFetch(async () => new Response('unexpected', { status: 200 }));
      globalThis.fetch = stub.fetch;
      expect(hasStoredRefresh()).toBe(false);
      expect(await sessionRefresh()).toBe(false);
      expect(stub.calls).toHaveLength(0);
      expect(getLastRefreshOutcome()).toBe('rejected');

      setDocumentCookie('harnesys.csrf=csrf-token-1');
      for (const status of [401, 403]) {
        globalThis.fetch = stubFetch(async () => new Response('unauthorized', { status })).fetch;
        expect(await sessionRefresh()).toBe(false);
        expect(getLastRefreshOutcome()).toBe('rejected');
      }
      expect(deadCount).toBe(2);
    } finally {
      unsubDead();
    }
  });

  test('sessionLogout calls /api/session/web/logout with credentials:include + X-CSRF-Token, scrubs localStorage, and notifies sessionDead', async () => {
    storage.setItem('harnesys.refresh', 'legacy-refresh');
    setDocumentCookie('harnesys.csrf=csrf-logout');
    let deadCount = 0;
    const unsubDead = subscribeSessionDead(() => {
      deadCount += 1;
    });
    const stub = stubFetch(async () => new Response(null, { status: 204 }));
    globalThis.fetch = stub.fetch;

    try {
      await sessionLogout();
      expect(stub.calls).toHaveLength(1);
      expect(stub.calls[0]?.url).toEndWith('/api/session/web/logout');
      expect(stub.calls[0]?.init?.credentials).toBe('include');
      expect(new Headers(stub.calls[0]?.init?.headers).get('x-csrf-token')).toBe('csrf-logout');
      expect(getAccess()).toBeNull();
      expect(storage.getItem('harnesys.refresh')).toBeNull();
      expect(deadCount).toBe(1);
    } finally {
      unsubDead();
    }
  });

  test('sessionOwnerInit and sessionAcceptInvite use web cookie endpoints and never write localStorage', async () => {
    storage.setItem('harnesys.refresh', 'legacy-refresh');
    let resetCount = 0;
    const unsubReset = subscribeSessionReset(() => {
      resetCount += 1;
    });

    try {
      const ownerStub = stubFetch(
        async () =>
          new Response(
            JSON.stringify({
              userId: 'u-owner',
              accessToken: 'owner-access-1',
              accessExpiresAt: '2026-12-30T00:00:00Z',
            }),
            { status: 201, headers: { 'Content-Type': 'application/json' } },
          ),
      );
      globalThis.fetch = ownerStub.fetch;
      await sessionOwnerInit({ login: 'owner', name: 'Owner', password: 'secret-password' });
      expect(ownerStub.calls[0]?.url).toEndWith('/api/session/web/owner/init');
      expect(ownerStub.calls[0]?.init?.credentials).toBe('include');
      expect(getAccess()).toBe('owner-access-1');
      expect(storage.getItem('harnesys.refresh')).toBeNull();

      const inviteStub = stubFetch(
        async () =>
          new Response(
            JSON.stringify({
              userId: 'u-bob',
              orgId: 'org-1',
              accessToken: 'invite-access-1',
              accessExpiresAt: '2026-12-30T00:00:00Z',
            }),
            { status: 201, headers: { 'Content-Type': 'application/json' } },
          ),
      );
      globalThis.fetch = inviteStub.fetch;
      const accepted = await sessionAcceptInvite({
        code: 'code-1',
        login: 'bob',
        password: 'bob-password',
      });
      expect(accepted).toEqual({ userId: 'u-bob', orgId: 'org-1' });
      expect(inviteStub.calls).toHaveLength(1);
      expect(inviteStub.calls[0]?.url).toEndWith('/api/invites/web/accept');
      expect(inviteStub.calls[0]?.init?.credentials).toBe('include');
      expect(getAccess()).toBe('invite-access-1');
      expect(storage.getItem('harnesys.refresh')).toBeNull();
      expect(resetCount).toBe(2);
    } finally {
      unsubReset();
    }
  });
});
