import { env } from '@/shared/config/env';
import { isAssistantDesktopWindow } from '@/shared/lib/desktop-window';
import {
  broadcastSessionGrant,
  broadcastSessionRevoked,
  configureSessionBridge,
  installDesktopSessionBridge,
  requestSessionFromMain,
} from './session-bridge';
import { readSessionJson, SessionFailure, toSessionFailure } from './session-errors';
import {
  buildSessionActionHeaders,
  isWebCookieSession,
  nonEmptyString,
  postSessionAction,
  postSessionJson,
  readCsrfCookie,
  readStoredRefresh,
  scrubLegacyStoredRefresh,
  storeRefresh,
  stripAccessHeader,
  withAccessHeader,
} from './session-transport';

export { installDesktopSessionBridge, SessionFailure };

export interface LoginGrant {
  accessToken: string;
  accessExpiresAt: string | null;
  refreshToken: string | null;
}

export interface AcceptInviteInput {
  code: string;
  login: string;
  password: string;
}

export interface AcceptedInviteSession {
  userId: string;
  orgId: string;
}

export interface OwnerInitInput {
  login: string;
  name: string;
  password: string;
}

export type RefreshOutcome = 'ok' | 'rejected' | 'transient';

let accessToken: string | null = null;
let refreshInflight: Promise<boolean> | null = null;
let lastRefreshOutcome: RefreshOutcome | null = null;
const deadListeners = new Set<() => void>();
const readyListeners = new Set<() => void>();
const resetListeners = new Set<() => void>();

export function hasStoredRefresh(): boolean {
  if (isWebCookieSession()) {
    scrubLegacyStoredRefresh();
    return readCsrfCookie() !== null;
  }
  return readStoredRefresh() !== null;
}

export function getLastRefreshOutcome(): RefreshOutcome | null {
  return lastRefreshOutcome;
}

export function subscribeSessionReady(listener: () => void): () => void {
  readyListeners.add(listener);
  return () => {
    readyListeners.delete(listener);
  };
}

export function subscribeSessionReset(listener: () => void): () => void {
  resetListeners.add(listener);
  return () => {
    resetListeners.delete(listener);
  };
}

export function getAccess(): string | null {
  return accessToken;
}

export function setAccess(token: string): void {
  accessToken = token;
}

export function clearAccess(): void {
  accessToken = null;
}

export function subscribeSessionDead(listener: () => void): () => void {
  deadListeners.add(listener);
  return () => {
    deadListeners.delete(listener);
  };
}

function notifyAll(listeners: Set<() => void>): void {
  for (const listener of listeners) {
    listener();
  }
}

function markSessionDead(source: 'local' | 'broker'): void {
  accessToken = null;
  if (isWebCookieSession()) {
    scrubLegacyStoredRefresh();
  } else if (!isAssistantDesktopWindow()) {
    storeRefresh(null);
  }
  notifyAll(deadListeners);
  if (source === 'local') {
    broadcastSessionRevoked();
  }
}

export function notifySessionDead(): void {
  markSessionDead('local');
}

function commitAccessGrant(token: string, broadcast: boolean): void {
  accessToken = token;
  lastRefreshOutcome = 'ok';
  notifyAll(resetListeners);
  notifyAll(readyListeners);
  if (broadcast) {
    broadcastSessionGrant(token);
  }
}

export async function sessionLogin(login: string, password: string): Promise<LoginGrant> {
  await installDesktopSessionBridge();
  const webMode = isWebCookieSession();
  if (webMode) {
    scrubLegacyStoredRefresh();
  }
  const path = webMode ? '/api/session/web/login' : '/api/session/login';
  const response = await postSessionJson(path, { login, password }, webMode);
  if (!response.ok) {
    throw await toSessionFailure(response);
  }
  const body = (await readSessionJson(response)) as {
    accessToken?: unknown;
    accessExpiresAt?: unknown;
    refreshToken?: unknown;
  };
  const nextAccess = nonEmptyString(body?.accessToken);
  if (nextAccess === null) {
    throw new SessionFailure(
      response.status,
      'SESSION_ERROR',
      'Login response has no access token',
    );
  }
  const refreshToken = webMode ? null : nonEmptyString(body.refreshToken);
  if (!webMode) {
    storeRefresh(refreshToken);
  }
  commitAccessGrant(nextAccess, !webMode);
  return {
    accessToken: nextAccess,
    accessExpiresAt: nonEmptyString(body.accessExpiresAt),
    refreshToken,
  };
}

async function performRefresh(): Promise<boolean> {
  const webMode = isWebCookieSession();
  const headers = buildSessionActionHeaders(webMode);
  if (headers === null) {
    lastRefreshOutcome = 'rejected';
    if (accessToken !== null) {
      notifySessionDead();
    }
    return false;
  }

  let response: Response;
  try {
    const path = webMode ? '/api/session/web/refresh' : '/api/session/refresh';
    response = await postSessionAction(path, headers);
  } catch {
    // Transient network failure: preserve session state so the user can retry.
    lastRefreshOutcome = 'transient';
    return false;
  }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      lastRefreshOutcome = 'rejected';
      notifySessionDead();
      return false;
    }
    // 5xx, 429, or other transient errors must not declare the session dead.
    lastRefreshOutcome = 'transient';
    return false;
  }
  const body = (await readSessionJson(response)) as {
    accessToken?: unknown;
    refreshToken?: unknown;
  };
  const nextAccess = nonEmptyString(body?.accessToken);
  if (nextAccess === null) {
    lastRefreshOutcome = 'transient';
    return false;
  }
  const nextRefresh = webMode ? null : nonEmptyString(body.refreshToken);
  if (nextRefresh !== null) {
    storeRefresh(nextRefresh);
  }
  accessToken = nextAccess;
  lastRefreshOutcome = 'ok';
  if (!webMode) {
    broadcastSessionGrant(accessToken);
  }
  return true;
}

export function sessionRefresh(options?: { forceRefresh?: boolean }): Promise<boolean> {
  if (!refreshInflight) {
    const refresh = isAssistantDesktopWindow()
      ? requestSessionFromMain(options?.forceRefresh === true)
      : performRefresh();
    refreshInflight = refresh.finally(() => {
      refreshInflight = null;
    });
  }
  return refreshInflight;
}

export async function sessionLogout(): Promise<void> {
  const webMode = isWebCookieSession();
  const path = webMode ? '/api/session/web/logout' : '/api/session/logout';
  const headers = buildSessionActionHeaders(webMode) ?? {};
  try {
    await postSessionAction(path, headers);
  } finally {
    if (webMode) {
      scrubLegacyStoredRefresh();
    }
    lastRefreshOutcome = 'rejected';
    markSessionDead('local');
  }
}

export async function sessionOwnerStatus(): Promise<boolean> {
  try {
    const response = await fetch(`${env.localHostOrigin}/api/session/owner/status`);
    if (!response.ok) {
      return true;
    }
    const body = (await readSessionJson(response)) as { initialized?: unknown };
    return body?.initialized !== false;
  } catch {
    return true;
  }
}

export async function sessionOwnerInit(input: OwnerInitInput): Promise<void> {
  const webMode = isWebCookieSession();
  if (webMode) {
    scrubLegacyStoredRefresh();
  }
  const path = webMode ? '/api/session/web/owner/init' : '/api/session/owner/init';
  const response = await postSessionJson(path, input, webMode);
  if (!response.ok) {
    throw await toSessionFailure(response);
  }
  if (webMode) {
    const body = (await readSessionJson(response)) as { accessToken?: unknown } | null;
    if (typeof body?.accessToken === 'string' && body.accessToken !== '') {
      commitAccessGrant(body.accessToken, false);
    }
  }
}

export async function sessionAcceptInvite(
  input: AcceptInviteInput,
): Promise<AcceptedInviteSession> {
  const webMode = isWebCookieSession();
  if (webMode) {
    scrubLegacyStoredRefresh();
  }
  const path = webMode ? '/api/invites/web/accept' : '/api/invites/accept';
  const response = await postSessionJson(path, input, webMode);
  if (!response.ok) {
    throw await toSessionFailure(response);
  }
  const body = (await readSessionJson(response)) as {
    userId?: unknown;
    orgId?: unknown;
    accessToken?: unknown;
  };
  const userId = nonEmptyString(body?.userId);
  const orgId = nonEmptyString(body?.orgId);
  if (userId === null || orgId === null) {
    throw new SessionFailure(response.status, 'SESSION_ERROR', 'Invite accept response is invalid');
  }
  if (webMode) {
    const nextAccess = nonEmptyString(body.accessToken);
    if (nextAccess === null) {
      throw new SessionFailure(
        response.status,
        'SESSION_ERROR',
        'Invite accept response has no session grant',
      );
    }
    commitAccessGrant(nextAccess, false);
    return { userId, orgId };
  }
  await sessionLogin(input.login, input.password);
  return { userId, orgId };
}

export async function authenticatedFetch(
  input: string | URL,
  init?: RequestInit,
): Promise<Response> {
  const response = await fetch(input, withAccessHeader(accessToken, init));
  if (response.status !== 401) {
    return response;
  }
  const swapped = await sessionRefresh({ forceRefresh: true });
  if (!swapped) {
    return response;
  }
  return fetch(input, withAccessHeader(accessToken, stripAccessHeader(init)));
}

scrubLegacyStoredRefresh();

configureSessionBridge({
  getAccessToken: () => accessToken,
  setAccessTokenFromBroker: (token) => {
    const previous = accessToken;
    accessToken = token;
    if (previous !== token) {
      notifyAll(readyListeners);
    }
  },
  onBrokerRevoked: () => markSessionDead('broker'),
  refreshMainSession: () => sessionRefresh(),
  hasStoredRefresh: () => hasStoredRefresh(),
});
