import type { EvalExperimentReport, EvalTrialTrace } from '@harnesys/contracts';
import { queryOptions } from '@tanstack/react-query';
import { apiJson } from './client';

const EVAL_LAB_QUERY_KEY = ['eval-lab'] as const;

function benchBase(orgId: string, benchId: string): string {
  return `/api/orgs/${encodeURIComponent(orgId)}/evals/${encodeURIComponent(benchId)}`;
}

export function evalBenchReportQueryKey(orgId: string, benchId: string) {
  return [...EVAL_LAB_QUERY_KEY, 'report', orgId, benchId] as const;
}

export function evalBenchTraceRootQueryKey(orgId: string, benchId: string) {
  return [...EVAL_LAB_QUERY_KEY, 'trace', orgId, benchId] as const;
}

export function evalTrialTraceQueryKey(
  orgId: string,
  benchId: string,
  trialId: string,
  fromSeq: number,
  limit: number,
) {
  return [...evalBenchTraceRootQueryKey(orgId, benchId), trialId, fromSeq, limit] as const;
}

export function getEvalExperimentReport(
  orgId: string,
  benchId: string,
): Promise<EvalExperimentReport> {
  return apiJson<EvalExperimentReport>(`${benchBase(orgId, benchId)}/report`);
}

export function getEvalTrialTrace(
  orgId: string,
  benchId: string,
  trialId: string,
  query: { fromSeq?: number; limit?: number } = {},
): Promise<EvalTrialTrace> {
  const params = new URLSearchParams();
  if (query.fromSeq !== undefined) {
    params.set('fromSeq', String(query.fromSeq));
  }
  if (query.limit !== undefined) {
    params.set('limit', String(query.limit));
  }
  const search = params.toString();
  const suffix = search.length > 0 ? `?${search}` : '';
  return apiJson<EvalTrialTrace>(
    `${benchBase(orgId, benchId)}/trials/${encodeURIComponent(trialId)}/trace${suffix}`,
  );
}

export function evalBenchReportQuery(orgId: string, benchId: string, enabled = true) {
  return queryOptions({
    queryKey: evalBenchReportQueryKey(orgId, benchId),
    queryFn: () => getEvalExperimentReport(orgId, benchId),
    enabled: Boolean(orgId && benchId && enabled),
  });
}

export function evalTrialTraceQuery(
  orgId: string,
  benchId: string,
  trialId: string,
  options: { limit?: number; fromSeq?: number; enabled?: boolean } = {},
) {
  const limit = options.limit ?? 100;
  const fromSeq = options.fromSeq ?? 0;
  const enabled = options.enabled ?? true;
  return queryOptions({
    queryKey: evalTrialTraceQueryKey(orgId, benchId, trialId, fromSeq, limit),
    queryFn: () => getEvalTrialTrace(orgId, benchId, trialId, { fromSeq, limit }),
    enabled: Boolean(orgId && benchId && trialId && enabled),
  });
}
