import type {
  LspRuntimeSettings,
  LspServerRole,
  OrgLspListResponse,
  UpsertOrgLspServerBody,
} from '@harnesys/contracts';
import { queryOptions } from '@tanstack/react-query';
import { apiJson } from './client';

export { type OrgLspEventHandlers, openOrgLspEvents } from './org-lsp-events';

export type { LspRuntimeSettings, LspServerRole, OrgLspListResponse, UpsertOrgLspServerBody };

function orgLspBase(orgId: string) {
  return `/api/orgs/${encodeURIComponent(orgId)}/lsp`;
}

function orgLspServerBase(orgId: string, serverId: string) {
  return `${orgLspBase(orgId)}/servers/${encodeURIComponent(serverId)}`;
}

function sourceLspBase(orgId: string, sourceId: string) {
  return `/api/orgs/${encodeURIComponent(orgId)}/sources/${encodeURIComponent(sourceId)}/lsp`;
}

export function orgLspQueryKey(orgId: string) {
  return ['orgs', orgId, 'lsp'] as const;
}

export function sourceLspQueryKey(orgId: string, sourceId: string) {
  return ['orgs', orgId, 'sources', sourceId, 'lsp'] as const;
}

export function getOrgLsp(orgId: string) {
  return apiJson<OrgLspListResponse>(orgLspBase(orgId));
}

export function orgLspQuery(orgId: string) {
  return queryOptions({
    queryKey: orgLspQueryKey(orgId),
    queryFn: () => getOrgLsp(orgId),
    enabled: Boolean(orgId),
  });
}

export function putOrgLsp(orgId: string, body: unknown) {
  return apiJson<OrgLspListResponse>(orgLspBase(orgId), {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export function putOrgLspRuntime(
  orgId: string,
  body: LspRuntimeSettings,
): Promise<OrgLspListResponse> {
  return apiJson<OrgLspListResponse>(`${orgLspBase(orgId)}/runtime`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export function upsertOrgLspServer(
  orgId: string,
  serverId: string,
  body: UpsertOrgLspServerBody,
): Promise<OrgLspListResponse> {
  return apiJson<OrgLspListResponse>(orgLspServerBase(orgId, serverId), {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export function deleteOrgLspServer(orgId: string, serverId: string): Promise<void> {
  return apiJson<void>(orgLspServerBase(orgId, serverId), { method: 'DELETE' });
}

export function installOrgLspBinary(orgId: string, serverId: string): Promise<OrgLspListResponse> {
  return apiJson<OrgLspListResponse>(`${orgLspServerBase(orgId, serverId)}/install-binary`, {
    method: 'POST',
  });
}

export interface EnsureOrgLspServerInput {
  serverId: string;
  command: string;
  args?: string[];
  extensionToLanguage: Record<string, string>;
  configured: boolean;
  binaryOk: boolean;
  role?: LspServerRole;
  installable?: boolean;
}

export async function ensureOrgLspServer(
  orgId: string,
  input: EnsureOrgLspServerInput,
): Promise<OrgLspListResponse> {
  let view: OrgLspListResponse | undefined;
  if (!input.configured) {
    view = await upsertOrgLspServer(orgId, input.serverId, {
      command: input.command,
      args: input.args,
      extensionToLanguage: input.extensionToLanguage,
      ...(input.role !== undefined ? { role: input.role } : {}),
    });
  }
  if (!input.binaryOk && input.installable !== false) {
    view = await installOrgLspBinary(orgId, input.serverId);
    const server = view.servers.find((entry) => entry.serverId === input.serverId);
    if (server !== undefined && !server.binaryOk) {
      throw new Error(
        `installed ${input.command} but it is not on PATH — check toolchain settings`,
      );
    }
  }
  return view ?? getOrgLsp(orgId);
}

export function restartOrgLspServer(orgId: string, serverId: string) {
  return apiJson<OrgLspListResponse>(
    `${orgLspBase(orgId)}/${encodeURIComponent(serverId)}/restart`,
    { method: 'POST' },
  );
}

export function stopOrgLspServer(orgId: string, serverId: string) {
  return apiJson<OrgLspListResponse>(`${orgLspBase(orgId)}/${encodeURIComponent(serverId)}/stop`, {
    method: 'POST',
  });
}

export function enableOrgLspServer(orgId: string, serverId: string) {
  return apiJson<OrgLspListResponse>(
    `${orgLspBase(orgId)}/${encodeURIComponent(serverId)}/enable`,
    { method: 'POST' },
  );
}

export function getSourceLsp(orgId: string, sourceId: string) {
  return apiJson<OrgLspListResponse>(sourceLspBase(orgId, sourceId));
}

export function sourceLspQuery(orgId: string, sourceId: string) {
  return queryOptions({
    queryKey: sourceLspQueryKey(orgId, sourceId),
    queryFn: () => getSourceLsp(orgId, sourceId),
    enabled: Boolean(orgId && sourceId),
  });
}

export function putSourceLsp(orgId: string, sourceId: string, body: unknown) {
  return apiJson<OrgLspListResponse>(sourceLspBase(orgId, sourceId), {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export interface LspQueryInput {
  sourceId: string;
  path: string;
  worktreeId?: string;
  line?: number;
  character?: number;
  text?: string;
}

export interface LspDocumentPosition {
  line: number;
  character: number;
}

export interface LspDocumentRange {
  start: LspDocumentPosition;
  end: LspDocumentPosition;
}

export interface LspDocumentChange {
  range?: LspDocumentRange;
  text: string;
}

export interface LspDocumentSyncInput {
  sourceId: string;
  path: string;
  worktreeId?: string;
  version: number;
  baseVersion?: number;
  text?: string;
  changes?: LspDocumentChange[];
}

export interface LspDocumentSyncResult {
  needSnapshot: boolean;
}

export interface OrgLspDiagnostic {
  path: string;
  line: number;
  character: number;
  endLine: number;
  endCharacter: number;
  severity: 'error' | 'warning' | 'information' | 'hint';
  message: string;
  source?: string;
  code?: string;
  serverId?: string;
}

export interface OrgLspDiagnosticsFrame {
  orgId: string;
  cwd: string;
  path?: string;
  serverId: string;
  diagnostics: OrgLspDiagnostic[];
}

function lspQueryBase(orgId: string) {
  return `/api/orgs/${encodeURIComponent(orgId)}/lsp`;
}

export function lspQuery<T>(
  orgId: string,
  method: string,
  input: unknown,
  signal?: AbortSignal,
): Promise<T> {
  return apiJson<T>(`${lspQueryBase(orgId)}/${method}`, {
    method: 'POST',
    body: JSON.stringify(input),
    ...(signal !== undefined ? { signal } : {}),
  });
}

export function lspDiagnostics(orgId: string, input: LspQueryInput, signal?: AbortSignal) {
  return lspQuery<OrgLspDiagnostic[]>(orgId, 'diagnostics', input, signal);
}

export function lspHover(orgId: string, input: LspQueryInput, signal?: AbortSignal) {
  return lspQuery<unknown>(orgId, 'hover', input, signal);
}

export function lspDefinition(orgId: string, input: LspQueryInput, signal?: AbortSignal) {
  return lspQuery<unknown[]>(orgId, 'definition', input, signal);
}

export function lspReferences(orgId: string, input: LspQueryInput, signal?: AbortSignal) {
  return lspQuery<unknown[]>(orgId, 'references', input, signal);
}

export function lspSyncDocument(
  orgId: string,
  input: LspDocumentSyncInput,
  signal?: AbortSignal,
): Promise<LspDocumentSyncResult> {
  return lspQuery<LspDocumentSyncResult>(orgId, 'documents', input, signal);
}
