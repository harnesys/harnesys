import type {
  CreateHostBody,
  GenerateHostKeyBody,
  GenerateHostKeyResult,
  HostKeyEntry,
  HostTestResult,
  HostView,
  ImportedSshHost,
  ScanHostKeyBody,
  TestHostBody,
  TrustHostKeyBody,
  UpdateHostBody,
} from '@harnesys/contracts';
import { queryOptions } from '@tanstack/react-query';
import { apiJson } from './client';

export type DeleteHostMode = 'connection' | 'full';

export interface HostsChangedFrame {
  orgId: string;
}

export interface HostJobChangedFrame {
  orgId: string;
  hostId: string;
  jobId: string;
  seq: number;
}

function hostsBase(orgId: string): string {
  return `/api/orgs/${encodeURIComponent(orgId)}/hosts`;
}

function hostPath(orgId: string, hostId: string): string {
  return `${hostsBase(orgId)}/${encodeURIComponent(hostId)}`;
}

export function listHosts(orgId: string): Promise<HostView[]> {
  return apiJson(hostsBase(orgId));
}

export function getHost(orgId: string, hostId: string): Promise<HostView> {
  return apiJson(hostPath(orgId, hostId));
}

export function createHost(orgId: string, body: CreateHostBody): Promise<HostView> {
  return apiJson(hostsBase(orgId), { method: 'POST', body: JSON.stringify(body) });
}

export function updateHost(orgId: string, hostId: string, body: UpdateHostBody): Promise<HostView> {
  return apiJson(hostPath(orgId, hostId), { method: 'PATCH', body: JSON.stringify(body) });
}

export function deleteHost(orgId: string, hostId: string, mode?: DeleteHostMode): Promise<void> {
  const query = mode ? `?mode=${encodeURIComponent(mode)}` : '';
  return apiJson(`${hostPath(orgId, hostId)}${query}`, { method: 'DELETE' });
}

export function listSshConfig(orgId: string): Promise<ImportedSshHost[]> {
  return apiJson(`${hostsBase(orgId)}/ssh-config`);
}

export function scanHostKeys(orgId: string, body: ScanHostKeyBody): Promise<HostKeyEntry[]> {
  return apiJson(`${hostsBase(orgId)}/scan-key`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function testHost(orgId: string, body: TestHostBody): Promise<HostTestResult> {
  return apiJson(`${hostsBase(orgId)}/test`, { method: 'POST', body: JSON.stringify(body) });
}

export function generateHostKey(
  orgId: string,
  body: GenerateHostKeyBody,
): Promise<GenerateHostKeyResult> {
  return apiJson(`${hostsBase(orgId)}/keys/generate`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function trustHostKey(
  orgId: string,
  hostId: string,
  body: TrustHostKeyBody,
): Promise<HostKeyEntry[]> {
  return apiJson(`${hostPath(orgId, hostId)}/trust-key`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function checkHost(
  orgId: string,
  hostId: string,
  signal?: AbortSignal,
): Promise<HostTestResult> {
  return apiJson(`${hostPath(orgId, hostId)}/check`, {
    method: 'POST',
    ...(signal ? { signal } : {}),
  });
}

export function hostsQueryKey(orgId: string) {
  return ['hosts', orgId] as const;
}

export function hostsQuery(orgId: string) {
  return queryOptions({
    queryKey: hostsQueryKey(orgId),
    queryFn: () => listHosts(orgId),
    enabled: Boolean(orgId),
  });
}

export function sshConfigQuery(orgId: string) {
  return queryOptions({
    queryKey: ['hosts', orgId, 'ssh-config'] as const,
    queryFn: () => listSshConfig(orgId),
    enabled: Boolean(orgId),
    staleTime: 30_000,
  });
}
