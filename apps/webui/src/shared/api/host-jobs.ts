import type { HostJob, ProvisionHostBody, UninstallHostBody } from '@harnesys/contracts';
import { queryOptions } from '@tanstack/react-query';
import { apiJson } from './client';

function hostPath(orgId: string, hostId: string, suffix: string): string {
  const base = `/api/orgs/${encodeURIComponent(orgId)}/hosts/${encodeURIComponent(hostId)}`;
  return suffix.length > 0 ? `${base}/${suffix}` : base;
}

export function provisionHost(
  orgId: string,
  hostId: string,
  body: ProvisionHostBody,
): Promise<HostJob> {
  return apiJson(hostPath(orgId, hostId, 'fleet/provision'), {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateHostWorker(orgId: string, hostId: string): Promise<HostJob> {
  return apiJson(hostPath(orgId, hostId, 'fleet/update'), { method: 'POST' });
}

export function restartHostWorker(orgId: string, hostId: string): Promise<HostJob> {
  return apiJson(hostPath(orgId, hostId, 'fleet/restart'), { method: 'POST' });
}

export function uninstallHostWorker(
  orgId: string,
  hostId: string,
  body: UninstallHostBody,
): Promise<HostJob> {
  return apiJson(hostPath(orgId, hostId, 'fleet/uninstall'), {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function getHostJob(
  orgId: string,
  hostId: string,
  jobId: string,
  since?: number,
): Promise<HostJob> {
  const query = since === undefined ? '' : `?since=${since}`;
  return apiJson(`${hostPath(orgId, hostId, 'jobs')}/${encodeURIComponent(jobId)}${query}`);
}

export function hostJobQueryKey(orgId: string, hostId: string, jobId: string) {
  return ['hosts', orgId, hostId, 'job', jobId] as const;
}

export function hostJobQuery(orgId: string, hostId: string, jobId: string) {
  return queryOptions({
    queryKey: hostJobQueryKey(orgId, hostId, jobId),
    queryFn: () => getHostJob(orgId, hostId, jobId),
    staleTime: Number.POSITIVE_INFINITY,
    enabled: Boolean(orgId && hostId && jobId),
  });
}
