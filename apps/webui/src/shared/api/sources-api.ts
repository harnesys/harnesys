import { apiUrl } from './client';
import { selfNodeCached } from './fleet';
import { authenticatedFetch } from './session';

export async function apiJson<T>(
  path: string,
  init?: RequestInit & { orgId?: string },
): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.orgId) {
    headers.set('X-Org-Id', init.orgId);
  }
  const surfaceHostId = selfNodeCached();
  if (surfaceHostId) {
    headers.set('X-Surface-Host-Id', surfaceHostId);
  }
  if (init?.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const { orgId: _orgId, ...rest } = init ?? {};
  const response = await authenticatedFetch(apiUrl(path), { ...rest, headers });
  if (response.status === 204) {
    return undefined as T;
  }
  const body = await readBody(response);
  if (!response.ok) {
    throw makeApiError(response, body);
  }
  return body as T;
}

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function makeApiError(response: Response, body: unknown): Error {
  const message =
    body && typeof body === 'object' && 'message' in body && typeof body.message === 'string'
      ? body.message
      : response.statusText || `request failed (${response.status})`;
  const errorCode =
    body && typeof body === 'object' && 'errorCode' in body && typeof body.errorCode === 'string'
      ? body.errorCode
      : null;
  const err = new Error(message) as Error & { status?: number; errorCode?: string | null };
  err.status = response.status;
  err.errorCode = errorCode;
  return err;
}
