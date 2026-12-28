import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { SessionOfflineBanner } from './session-offline-banner';
import {
  bindUnauthenticatedRouterGuard,
  type RedirectLocation,
  resolveInitialGateState,
  resolveUnauthenticatedRedirect,
  type SessionGateRouter,
  sanitizeReturnTo,
} from './session-redirect';

function createFakeRouter(initial: RedirectLocation) {
  const listeners = new Set<(state: { location: RedirectLocation }) => void>();
  const navigations: Array<{ to: string; replace?: boolean }> = [];
  let current: RedirectLocation = initial;

  const router: SessionGateRouter = {
    get state() {
      return { location: current };
    },
    navigate(to: string, opts?: { replace?: boolean }) {
      navigations.push({ to, replace: opts?.replace });
      const parsed = new URL(to, 'http://harnesys.invalid');
      current = { pathname: parsed.pathname, search: parsed.search, hash: parsed.hash };
      for (const listener of listeners) {
        listener({ location: current });
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };

  return {
    router,
    navigations,
    push(location: RedirectLocation) {
      current = location;
      for (const listener of listeners) {
        listener({ location: current });
      }
    },
  };
}

describe('SessionGate returnTo sanitization and redirects', () => {
  test('allows only safe same-origin relative returnTo paths', () => {
    expect(sanitizeReturnTo('/o/org-1')).toBe('/o/org-1');
    expect(sanitizeReturnTo('/o/org-1/thread/t-1?tab=2#msg')).toBe('/o/org-1/thread/t-1?tab=2#msg');
    expect(sanitizeReturnTo('/')).toBe('/');

    expect(sanitizeReturnTo('//evil.example/phish')).toBeNull();
    expect(sanitizeReturnTo('https://evil.example/phish')).toBeNull();
    expect(sanitizeReturnTo('javascript:alert(1)')).toBeNull();
    expect(sanitizeReturnTo('/\\evil.example')).toBeNull();
    expect(sanitizeReturnTo('/login')).toBeNull();
    expect(sanitizeReturnTo('/signup')).toBeNull();
    expect(sanitizeReturnTo('/accept?code=abc')).toBeNull();
    expect(sanitizeReturnTo('')).toBeNull();
    expect(sanitizeReturnTo(null)).toBeNull();
  });

  test('redirects immediately when navigating from /accept to protected routes while signed out', () => {
    const fake = createFakeRouter({ pathname: '/accept', search: '?code=expired', hash: '' });
    const unsub = bindUnauthenticatedRouterGuard(fake.router, 'login');

    try {
      expect(fake.navigations).toEqual([]);

      fake.push({ pathname: '/', search: '', hash: '' });
      expect(fake.navigations).toEqual([{ to: '/login', replace: true }]);

      fake.push({ pathname: '/o/org-42/thread/t-7', search: '?focus=1', hash: '' });
      expect(fake.navigations[1]).toEqual({
        to: '/login?returnTo=%2Fo%2Forg-42%2Fthread%2Ft-7%3Ffocus%3D1',
        replace: true,
      });
    } finally {
      unsub();
    }
  });

  test('redirects to /signup when owner is not initialized and preserves safe returnTo', () => {
    expect(
      resolveUnauthenticatedRedirect('signup', { pathname: '/o/org-1', search: '', hash: '' }),
    ).toBe('/signup?returnTo=%2Fo%2Forg-1');
    expect(resolveUnauthenticatedRedirect('signup', { pathname: '/accept' })).toBeNull();
    expect(resolveUnauthenticatedRedirect('signup', { pathname: '/signup' })).toBeNull();
  });
});

describe('SessionGate offline resilience', () => {
  test('enters offline state when initial refresh fails transiently while a refresh token exists', async () => {
    let ownerStatusCalled = false;
    const next = await resolveInitialGateState({
      assistantWindow: false,
      refresh: () => Promise.resolve(false),
      hasStoredRefresh: () => true,
      getLastRefreshOutcome: () => 'transient',
      ownerStatus: () => {
        ownerStatusCalled = true;
        return Promise.resolve(true);
      },
    });
    expect(next).toBe('offline');
    expect(ownerStatusCalled).toBe(false);
  });

  test('falls back to login/signup when refresh is explicitly rejected or no token is stored', async () => {
    expect(
      await resolveInitialGateState({
        assistantWindow: false,
        refresh: () => Promise.resolve(false),
        hasStoredRefresh: () => false,
        getLastRefreshOutcome: () => 'rejected',
        ownerStatus: () => Promise.resolve(true),
      }),
    ).toBe('login');

    expect(
      await resolveInitialGateState({
        assistantWindow: false,
        refresh: () => Promise.resolve(false),
        hasStoredRefresh: () => false,
        getLastRefreshOutcome: () => 'transient',
        ownerStatus: () => Promise.resolve(false),
      }),
    ).toBe('signup');
  });

  test('renders SessionOfflineBanner with retry and sign-in recovery controls', () => {
    const html = renderToStaticMarkup(
      <SessionOfflineBanner onRetry={() => undefined} onSignInAgain={() => undefined} />,
    );
    expect(html).toContain('data-testid="session-offline-banner"');
    expect(html).toContain('data-testid="session-offline-retry"');
    expect(html).toContain('Retry');
    expect(html).toContain('Sign in again');
  });
});
