import type { RefreshOutcome } from '@/shared/api/session';

export const PUBLIC_PATHS = new Set(['/accept']);

const AUTH_PATHS = new Set(['/login', '/signup', '/accept']);

export type GateState = 'checking' | 'offline' | 'login' | 'signup' | 'ready';

export interface RedirectLocation {
  pathname: string;
  search?: string;
  hash?: string;
}

export interface SessionGateRouter {
  state: { location: RedirectLocation };
  navigate: (to: string, opts?: { replace?: boolean }) => Promise<void> | void;
  subscribe: (listener: (state: { location: RedirectLocation }) => void) => () => void;
}

/**
 * Validates that a `returnTo` target is a safe same-origin relative path
 * (starts with `/` and not `//`, no backslashes or control characters, and not
 * an auth route that would loop back to login/signup).
 */
export function sanitizeReturnTo(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return null;
  }
  if (/[\r\n\\]/.test(trimmed)) {
    return null;
  }
  try {
    const parsed = new URL(trimmed, 'http://harnesys.invalid');
    if (parsed.origin !== 'http://harnesys.invalid') {
      return null;
    }
    if (AUTH_PATHS.has(parsed.pathname)) {
      return null;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}

export function resolveUnauthenticatedRedirect(
  state: 'login' | 'signup',
  location: RedirectLocation,
): string | null {
  if (PUBLIC_PATHS.has(location.pathname)) {
    return null;
  }
  const targetPath = state === 'login' ? '/login' : '/signup';
  if (location.pathname === targetPath) {
    return null;
  }
  const current = `${location.pathname}${location.search ?? ''}${location.hash ?? ''}`;
  const safeReturnTo = sanitizeReturnTo(current);
  if (safeReturnTo && safeReturnTo !== '/') {
    return `${targetPath}?returnTo=${encodeURIComponent(safeReturnTo)}`;
  }
  return targetPath;
}

export async function resolveInitialGateState(deps: {
  assistantWindow: boolean;
  refresh: () => Promise<boolean>;
  hasStoredRefresh: () => boolean;
  getLastRefreshOutcome: () => RefreshOutcome | null;
  ownerStatus: () => Promise<boolean>;
}): Promise<Exclude<GateState, 'checking'>> {
  const swapped = await deps.refresh();
  if (swapped) {
    return 'ready';
  }
  if (
    !deps.assistantWindow &&
    deps.hasStoredRefresh() &&
    deps.getLastRefreshOutcome() === 'transient'
  ) {
    return 'offline';
  }
  if (deps.assistantWindow) {
    return 'login';
  }
  const ownerInitialized = await deps.ownerStatus();
  return ownerInitialized ? 'login' : 'signup';
}

export function bindUnauthenticatedRouterGuard(
  router: SessionGateRouter,
  state: 'login' | 'signup',
): () => void {
  const enforce = (location: RedirectLocation) => {
    const target = resolveUnauthenticatedRedirect(state, location);
    if (target !== null) {
      void router.navigate(target, { replace: true });
    }
  };
  enforce(router.state.location);
  return router.subscribe((routerState) => {
    enforce(routerState.location);
  });
}
