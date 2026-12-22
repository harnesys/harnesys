import type { TerminalSessionRecord } from '@harnesys/studio-shared';
import { getActiveOrgId } from './active-org';
import { ApiError, apiJson } from './client';

export type { TerminalSessionRecord };

function terminalsUrl(projectId: string): string {
  const orgId = getActiveOrgId();
  if (!orgId) {
    throw new Error('No active org');
  }
  return `/api/orgs/${encodeURIComponent(orgId)}/sources/${encodeURIComponent(projectId)}/terminals`;
}

export interface ListTerminalsOptions {
  includeArchived?: boolean;
}

export function listOrgTerminals(
  orgId: string,
  options: ListTerminalsOptions = {},
): Promise<TerminalSessionRecord[]> {
  const query = options.includeArchived ? '?includeArchived=true' : '';
  return apiJson(`/api/orgs/${encodeURIComponent(orgId)}/terminals${query}`);
}

export function createHostTerminal(
  orgId: string,
  connectionId: string,
  cwd?: string,
  purpose?: 'logs',
): Promise<TerminalSessionRecord> {
  const body = {
    connectionId,
    ...(cwd === undefined ? {} : { cwd }),
    ...(purpose === undefined ? {} : { purpose }),
  };
  return apiJson(`/api/orgs/${encodeURIComponent(orgId)}/terminals`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

const HOST_TERMINAL_ERROR_CODES = [
  'AUTH_FAILED',
  'HOST_KEY_UNTRUSTED',
  'HOST_KEY_CHANGED',
  'SECRET_MISSING',
];

export function isHostTerminalError(error: unknown): boolean {
  if (!(error instanceof ApiError) || !error.body || typeof error.body !== 'object') {
    return false;
  }
  const code = (error.body as { errorCode?: unknown }).errorCode;
  return typeof code === 'string' && HOST_TERMINAL_ERROR_CODES.includes(code);
}

export function createTerminal(projectId: string, cwd?: string): Promise<TerminalSessionRecord> {
  return apiJson(terminalsUrl(projectId), {
    method: 'POST',
    body: JSON.stringify(cwd ? { cwd } : {}),
  });
}

export function renameTerminal(
  projectId: string,
  sessionId: string,
  title: string,
): Promise<TerminalSessionRecord> {
  return apiJson(`${terminalsUrl(projectId)}/${encodeURIComponent(sessionId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ title }),
  });
}

export function renameOrgTerminal(
  sessionId: string,
  title: string,
): Promise<TerminalSessionRecord> {
  const orgId = getActiveOrgId();
  if (!orgId) {
    throw new Error('No active org');
  }
  return apiJson(
    `/api/orgs/${encodeURIComponent(orgId)}/terminals/${encodeURIComponent(sessionId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    },
  );
}

export function deleteTerminal(projectId: string, sessionId: string): Promise<void> {
  return apiJson(`${terminalsUrl(projectId)}/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
  });
}

export function deleteOrgTerminal(sessionId: string): Promise<void> {
  const orgId = getActiveOrgId();
  if (!orgId) {
    throw new Error('No active org');
  }
  return apiJson(
    `/api/orgs/${encodeURIComponent(orgId)}/terminals/${encodeURIComponent(sessionId)}`,
    { method: 'DELETE' },
  );
}

export function stopTerminal(projectId: string, sessionId: string): Promise<void> {
  return apiJson(`${terminalsUrl(projectId)}/${encodeURIComponent(sessionId)}/stop`, {
    method: 'POST',
  });
}

export function stopOrgTerminal(sessionId: string): Promise<void> {
  const orgId = getActiveOrgId();
  if (!orgId) {
    throw new Error('No active org');
  }
  return apiJson(
    `/api/orgs/${encodeURIComponent(orgId)}/terminals/${encodeURIComponent(sessionId)}/stop`,
    { method: 'POST' },
  );
}

export function setTerminalArchived(
  projectId: string,
  sessionId: string,
  archived: boolean,
): Promise<void> {
  const action = archived ? 'archive' : 'unarchive';
  return apiJson(`${terminalsUrl(projectId)}/${encodeURIComponent(sessionId)}/${action}`, {
    method: 'PATCH',
  });
}

export function setOrgTerminalArchived(sessionId: string, archived: boolean): Promise<void> {
  const orgId = getActiveOrgId();
  if (!orgId) {
    throw new Error('No active org');
  }
  const action = archived ? 'archive' : 'unarchive';
  return apiJson(
    `/api/orgs/${encodeURIComponent(orgId)}/terminals/${encodeURIComponent(sessionId)}/${action}`,
    { method: 'PATCH' },
  );
}
