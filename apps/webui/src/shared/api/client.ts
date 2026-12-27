import { env } from '@/shared/config/env';
import { getActiveOrgId } from './active-org';
import { selfNodeCached } from './self-node';
import { authenticatedFetch } from './session';

export class ApiError extends Error {
  status: number;
  body?: unknown;
  constructor(status: number, message: string, body?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

export type ApiJsonOptions = RequestInit;

export function apiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }
  const p = path.startsWith('/') ? path : `/${path}`;
  return `${env.localHostOrigin}${p}`;
}

function pathnameOf(path: string): string {
  return /^https?:\/\//i.test(path) ? new URL(path).pathname : (path.split('?')[0] ?? path);
}

function isMachineOrgsPath(path: string): boolean {
  const pathname = pathnameOf(path);
  return (
    pathname === '/api/orgs' ||
    /^\/api\/orgs\/[^/]+$/.test(pathname) ||
    /^\/api\/orgs\/[^/]+\/activate$/.test(pathname)
  );
}

function pathOrgIdFromApiPath(path: string): string | null {
  const match = /^\/api\/orgs\/([^/]+)\//.exec(pathnameOf(path));
  const raw = match?.[1];
  if (raw === undefined) {
    return null;
  }
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = raw;
  }
  if (!decoded || decoded === 'activate') {
    return null;
  }
  return decoded;
}

/**
 * The path org is authoritative for `/api/orgs/:orgId/...` endpoints; sending the
 * active org from another window or an unfinished onboarding flow would trip the
 * server's path/header scope guard.
 */
export function orgIdHeaderForPath(path: string, activeOrgId: string | null): string | null {
  if (isMachineOrgsPath(path)) {
    return null;
  }
  return pathOrgIdFromApiPath(path) ?? activeOrgId;
}

function applyAuthHeaders(headers: Headers, path: string): void {
  if (!headers.has('X-Org-Id')) {
    const orgId = orgIdHeaderForPath(path, getActiveOrgId());
    if (orgId) {
      headers.set('X-Org-Id', orgId);
    }
  }
  const surfaceHostId = selfNodeCached();
  if (surfaceHostId && !headers.has('X-Surface-Host-Id')) {
    headers.set('X-Surface-Host-Id', surfaceHostId);
  }
}

interface ErrorResponseLike {
  error?: unknown;
  message?: unknown;
  details?: { issues?: Array<{ path?: unknown[]; message?: string }> };
}

function issueText(issues: Array<{ path?: unknown[]; message?: string }>): string {
  return issues
    .map((issue) =>
      issue.path && issue.path.length > 0
        ? `${issue.path.map(String).join('.')}: ${issue.message ?? 'invalid'}`
        : (issue.message ?? 'invalid'),
    )
    .join('; ');
}

function errorMessageFromBody(body: unknown, fallback: string): string {
  if (!body || typeof body !== 'object') {
    return fallback;
  }
  const record = body as ErrorResponseLike;
  if (typeof record.error === 'string' && record.error.length > 0) {
    return record.error;
  }
  if (typeof record.message === 'string' && record.message.length > 0) {
    const issues = record.details?.issues;
    return issues && issues.length > 0 ? `${record.message}: ${issueText(issues)}` : record.message;
  }
  return fallback;
}

async function throwIfNotOk(response: Response): Promise<void> {
  if (response.ok) {
    return;
  }
  let message = response.statusText || 'Request failed';
  let body: unknown;
  try {
    body = await response.json();
    message = errorMessageFromBody(body, message);
  } catch {
    // keep status text
  }
  throw new ApiError(response.status, message, body);
}

export async function apiJson<T>(path: string, init?: ApiJsonOptions): Promise<T> {
  return requestJson<T>(path, init);
}

async function requestJson<T>(path: string, init?: ApiJsonOptions): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  applyAuthHeaders(headers, path);
  const response = await authenticatedFetch(apiUrl(path), { ...init, headers });
  if (response.status === 204) {
    return undefined as T;
  }
  await throwIfNotOk(response);
  return (await response.json()) as T;
}
