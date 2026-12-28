import { env } from '@/shared/config/env';
import { isDesktopShell } from '@/shared/lib/desktop-window';

export const REFRESH_STORAGE_KEY = 'harnesys.refresh';
export const REFRESH_TOKEN_HEADER = 'x-refresh-token';
export const CSRF_COOKIE_NAME = 'harnesys.csrf';
export const CSRF_TOKEN_HEADER = 'x-csrf-token';

export function isWebCookieSession(): boolean {
  return !isDesktopShell();
}

export function scrubLegacyStoredRefresh(): void {
  if (!isWebCookieSession()) {
    return;
  }
  try {
    localStorage.removeItem(REFRESH_STORAGE_KEY);
  } catch {
    return;
  }
}

export function readCsrfCookie(): string | null {
  if (typeof document === 'undefined' || typeof document.cookie !== 'string') {
    return null;
  }
  for (const part of document.cookie.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) {
      continue;
    }
    const name = part.slice(0, eq).trim();
    if (name !== CSRF_COOKIE_NAME) {
      continue;
    }
    const rawValue = part.slice(eq + 1).trim();
    if (rawValue === '') {
      return null;
    }
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return rawValue;
    }
  }
  return null;
}

export function readStoredRefresh(): string | null {
  try {
    return localStorage.getItem(REFRESH_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function storeRefresh(token: string | null): void {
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

export function postSessionJson(path: string, body: unknown, webMode: boolean): Promise<Response> {
  return fetch(`${env.localHostOrigin}${path}`, {
    method: 'POST',
    ...(webMode ? { credentials: 'include' as const } : {}),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export function postSessionAction(
  path: string,
  headers: Record<string, string>,
): Promise<Response> {
  return fetch(`${env.localHostOrigin}${path}`, {
    method: 'POST',
    credentials: 'include',
    headers,
  });
}

export function withAccessHeader(
  accessToken: string | null,
  init?: RequestInit,
): RequestInit | undefined {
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

export function stripAccessHeader(init?: RequestInit): RequestInit | undefined {
  const headers = new Headers(init?.headers);
  if (!headers.has('Authorization')) {
    return init;
  }
  headers.delete('Authorization');
  return { ...init, headers };
}

export function buildSessionActionHeaders(webMode: boolean): Record<string, string> | null {
  if (webMode) {
    scrubLegacyStoredRefresh();
    const csrfToken = readCsrfCookie();
    return csrfToken === null ? null : { [CSRF_TOKEN_HEADER]: csrfToken };
  }
  const stored = readStoredRefresh();
  return stored === null ? {} : { [REFRESH_TOKEN_HEADER]: stored };
}

export function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}
