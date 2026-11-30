import type { HostDoctorReport } from '@harnesys/contracts';
import { apiJson } from './client';

export function runHostDoctor(orgId: string, hostId: string): Promise<HostDoctorReport> {
  return apiJson(
    `/api/orgs/${encodeURIComponent(orgId)}/hosts/${encodeURIComponent(hostId)}/doctor`,
    { method: 'POST' },
  );
}
