import type {
  AutomationItem,
  AutomationKind,
  ListAutomationKindsResponse,
  ListAutomationsResponse,
} from '@harnesys/contracts';
import { queryOptions } from '@tanstack/react-query';
import { getActiveOrgId } from './active-org';
import { ApiError, apiJson } from './client';

function requireOrgId(orgId?: string): string {
  const resolved = orgId ?? getActiveOrgId();
  if (!resolved) {
    throw new ApiError(400, 'No active organization');
  }
  return resolved;
}

export function automationsBase(orgId: string): string {
  return `/api/orgs/${encodeURIComponent(orgId)}/automations`;
}

export function listAutomations(orgId?: string): Promise<AutomationItem[]> {
  const resolved = requireOrgId(orgId);
  return apiJson<ListAutomationsResponse>(automationsBase(resolved)).then((res) => res.items);
}

export function listAutomationKinds(orgId?: string): Promise<AutomationKind[]> {
  const resolved = requireOrgId(orgId);
  return apiJson<ListAutomationKindsResponse>(`${automationsBase(resolved)}/kinds`).then(
    (res) => res.items,
  );
}

export function automationKindsQueryKey(orgId: string) {
  return ['automations', orgId, 'kinds'] as const;
}

export function automationKindsQuery(orgId: string) {
  return queryOptions({
    queryKey: automationKindsQueryKey(orgId),
    queryFn: () => listAutomationKinds(orgId),
  });
}
