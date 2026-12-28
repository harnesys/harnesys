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

export { installDesktopSessionBridge, SessionFailure };

export interface LoginGrant {
  accessToken: string;
  accessExpiresAt: string | null;
  refreshToken: string | null;
}

export type RefreshOutcome = 'ok' | 'rejected' | 'transient';

let accessToken: string | null = null;
let refreshInflight: Promise<boolean> | null = null;
let lastRefreshOutcome: RefreshOutcome | null = null;
const deadListeners = new Set<() => void>();
const readyListeners = new Set<() => void>();
const resetListeners = new Set<() => void>();
const REFRESH_STORAGE_KEY = 'harnesys.refresh';
const REFRESH_TOKEN_HEADER = 'x-refresh-token';

function readStoredRefresh(): string | null {
  try {
    return localStorage.getItem(REFRESH_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function hasStoredRefresh(): boolean {
  return readStoredRefresh() !== null;
}

export function getLastRefreshOutcome(): RefreshOutcome | null {
  return lastRefreshOutcome;
}

function storeRefresh(token: string | null): void {
  try {
    if (token === null) {
      localStorage.removeItem(REFRESH_STORAGE_KEY);
    } else {
      localStorage.setItem(REFRESH_STORAGE_KEY, token);
    }
  } catch {
    return;
  }
}

function notifySessionReady(): void {
  for (const listener of readyListeners) {
    listener();
  }
}

function notifySessionReset(): void {
  for (const listener of resetListeners) {
    listener();
  }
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

function markSessionDead(source: 'local' | 'broker'): void {
  accessToken = null;
  if (!isAssistantDesktopWindow()) {
    storeRefresh(null);
  }
  for (const listener of deadListeners) {
    listener();
  }
  if (source === 'local') {
    broadcastSessionRevoked();
  }
}

export function notifySessionDead(): void {
  markSessionDead('local');
}

export async function sessionLogin(login: string, password: string): Promise<LoginGrant> {
  await installDesktopSessionBridge();
  const response = await fetch(`${env.localHostOrigin}/api/session/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ login, password }),
  });
  if (!response.ok) {
    throw await toSessionFailure(response);
  }
  const body = (await readSessionJson(response)) as {
    accessToken?: unknown;
    accessExpiresAt?: unknown;
    refreshToken?: unknown;
  };
  if (typeof body?.accessToken !== 'string' || body.accessToken === '') {
    throw new SessionFailure(
      response.status,
      'SESSION_ERROR',
      'Login response has no access token',
    );
  }
  const refreshToken =
    typeof body.refreshToken === 'string' && body.refreshToken !== '' ? body.refreshToken : null;
  storeRefresh(refreshToken);
  accessToken = body.accessToken;
  lastRefreshOutcome = 'ok';
  notifySessionReset();
  notifySessionReady();
  broadcastSessionGrant(accessToken);
  return {
    accessToken: body.accessToken,
    accessExpiresAt: typeof body.accessExpiresAt === 'string' ? body.accessExpiresAt : null,
    refreshToken,
  };
}

async function performRefresh(): Promise<boolean> {
  const stored = readStoredRefresh();
  let response: Response;
  try {
    response = await fetch(`${env.localHostOrigin}/api/session/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: stored === null ? {} : { [REFRESH_TOKEN_HEADER]: stored },
    });
  } catch {
    // Transient network failure: keep the stored refresh token so the user can retry.
    lastRefreshOutcome = 'transient';
    return false;
  }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      lastRefreshOutcome = 'rejected';
      notifySessionDead();
      return false;
    }
    // 5xx, 429, or other transient errors must not wipe the refresh token.
    lastRefreshOutcome = 'transient';
    return false;
  }
  const body = (await readSessionJson(response)) as {
    accessToken?: unknown;
    refreshToken?: unknown;
  };
  if (typeof body?.accessToken !== 'string' || body.accessToken === '') {
    lastRefreshOutcome = 'transient';
    return false;
  }
  if (typeof body.refreshToken === 'string' && body.refreshToken !== '') {
    storeRefresh(body.refreshToken);
  }
  accessToken = body.accessToken;
  lastRefreshOutcome = 'ok';
  broadcastSessionGrant(accessToken);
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
  const stored = readStoredRefresh();
  try {
    await fetch(`${env.localHostOrigin}/api/session/logout`, {
      method: 'POST',
      credentials: 'include',
      headers: stored === null ? {} : { [REFRESH_TOKEN_HEADER]: stored },
    });
  } finally {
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

export interface OwnerInitInput {
  login: string;
  name: string;
  password: string;
}

export async function sessionOwnerInit(input: OwnerInitInput): Promise<void> {
  const response = await fetch(`${env.localHostOrigin}/api/session/owner/init`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    throw await toSessionFailure(response);
  }
}

function withAccessHeader(init?: RequestInit): RequestInit | undefined {
  if (!accessToken) {
    return init;
  }
  const headers = new Headers(init?.headers);
  if (headers.has('Authorization')) {
    return init;
  }
  headers.set('Authorization', `Bearer ${accessToken}`);
  return { ...init, headers };
}

function bearerOf(init?: RequestInit): RequestInit | undefined {
  const headers = new Headers(init?.headers);
  if (!headers.has('Authorization')) {
    return init;
  }
  headers.delete('Authorization');
  return { ...init, headers };
}

export async function authenticatedFetch(
  input: string | URL,
  init?: RequestInit,
): Promise<Response> {
  const response = await fetch(input, withAccessHeader(init));
  if (response.status !== 401) {
    return response;
  }
  const swapped = await sessionRefresh({ forceRefresh: true });
  if (!swapped) {
    return response;
  }
  return fetch(input, withAccessHeader(bearerOf(init)));
}

configureSessionBridge({
  getAccessToken: () => accessToken,
  setAccessTokenFromBroker: (token) => {
    const previous = accessToken;
    accessToken = token;
    if (previous !== token) {
      notifySessionReady();
    }
  },
  onBrokerRevoked: () => markSessionDead('broker'),
  refreshMainSession: () => sessionRefresh(),
  hasStoredRefresh: () => readStoredRefresh() !== null,
});
