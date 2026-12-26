import { apiJson } from '@/shared/api/client';
import type {
  PriceOverride,
  PriceOverridesResponse,
  UsageGroupBy,
  UsageIssuesReport,
  UsageReport,
  UsageRepriceResult,
  UsageRunsReport,
} from '../model/usage';

function usageBase(orgId: string) {
  return `/api/orgs/${orgId}/usage`;
}

export interface UsageQueryParams {
  groupBy?: UsageGroupBy;
  from?: string;
  to?: string;
  agents?: string[];
  models?: string[];
}

export interface UsageRowsQueryParams {
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
  agents?: string[];
  models?: string[];
  q?: string;
}

export function getUsage(orgId: string, params: UsageQueryParams): Promise<UsageReport> {
  const search = new URLSearchParams();
  if (params.groupBy) {
    search.set('groupBy', params.groupBy);
  }
  if (params.from) {
    search.set('from', params.from);
  }
  if (params.to) {
    search.set('to', params.to);
  }
  appendIds(search, 'agents', params.agents);
  appendIds(search, 'models', params.models);
  return apiJson<UsageReport>(`${usageBase(orgId)}?${search.toString()}`);
}

export function getUsageRuns(
  orgId: string,
  params: UsageRowsQueryParams,
): Promise<UsageRunsReport> {
  const search = new URLSearchParams();
  appendRowsQuery(search, params);
  return apiJson<UsageRunsReport>(`${usageBase(orgId)}/runs?${search.toString()}`);
}

export function getUsageIssues(
  orgId: string,
  params: UsageRowsQueryParams,
): Promise<UsageIssuesReport> {
  const search = new URLSearchParams();
  appendRowsQuery(search, params);
  return apiJson<UsageIssuesReport>(`${usageBase(orgId)}/issues?${search.toString()}`);
}

export function repriceUsage(
  orgId: string,
  body: { from?: string; to?: string; modelId?: string; dryRun: boolean },
): Promise<UsageRepriceResult> {
  return apiJson<UsageRepriceResult>(`${usageBase(orgId)}/reprice`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function getPriceOverrides(orgId: string): Promise<PriceOverridesResponse> {
  return apiJson<PriceOverridesResponse>(`${usageBase(orgId)}/price-overrides`);
}

export function setPriceOverride(
  orgId: string,
  body: { modelId: string; inputPer1M: number; outputPer1M: number },
): Promise<PriceOverride> {
  return apiJson<PriceOverride>(`${usageBase(orgId)}/price-overrides`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export function deletePriceOverride(orgId: string, modelId: string): Promise<{ removed: boolean }> {
  return apiJson<{ removed: boolean }>(
    `${usageBase(orgId)}/price-overrides/${encodeURIComponent(modelId)}`,
    { method: 'DELETE' },
  );
}

function appendRowsQuery(search: URLSearchParams, params: UsageRowsQueryParams): void {
  if (params.from) {
    search.set('from', params.from);
  }
  if (params.to) {
    search.set('to', params.to);
  }
  if (params.limit !== undefined) {
    search.set('limit', String(params.limit));
  }
  if (params.offset !== undefined) {
    search.set('offset', String(params.offset));
  }
  appendIds(search, 'agents', params.agents);
  appendIds(search, 'models', params.models);
  if (params.q?.trim()) {
    search.set('q', params.q.trim());
  }
}

function appendIds(search: URLSearchParams, key: string, ids: string[] | undefined): void {
  if (ids && ids.length > 0) {
    search.set(key, ids.join(','));
  }
}
