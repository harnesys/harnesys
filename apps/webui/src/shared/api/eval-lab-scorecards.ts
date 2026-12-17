import type {
  EvalScorecard,
  EvalScorecardSummary,
  EvalScorecardsResponse,
  PublishEvalScorecardBody,
  PublishEvalScorecardResponse,
} from '@harnesys/contracts';
import { queryOptions } from '@tanstack/react-query';
import { apiJson } from './client';

const EVAL_LAB_QUERY_KEY = ['eval-lab'] as const;

export interface EvalScorecardFilters {
  agentId?: string;
  variantHash?: string;
  suiteKey?: string;
}

export type { EvalScorecard, EvalScorecardSummary, EvalScorecardsResponse };

function evalBase(orgId: string): string {
  return `/api/orgs/${encodeURIComponent(orgId)}/evals`;
}

function scorecardsBase(orgId: string): string {
  return `${evalBase(orgId)}/scorecards`;
}

function scorecardQueryString(filters: EvalScorecardFilters): string {
  const params = new URLSearchParams();
  const entries: Array<[string, string | undefined]> = [
    ['agentId', filters.agentId],
    ['variantHash', filters.variantHash],
    ['suiteKey', filters.suiteKey],
  ];
  for (const [key, value] of entries) {
    const trimmed = value?.trim();
    if (trimmed) {
      params.set(key, trimmed);
    }
  }
  const query = params.toString();
  return query.length > 0 ? `?${query}` : '';
}

export function evalScorecardsRootQueryKey(orgId: string) {
  return [...EVAL_LAB_QUERY_KEY, 'scorecards', orgId] as const;
}

export function evalScorecardsQueryKey(orgId: string, filters: EvalScorecardFilters = {}) {
  return [
    ...evalScorecardsRootQueryKey(orgId),
    'list',
    filters.agentId?.trim() ?? 'all',
    filters.variantHash?.trim() ?? 'all',
    filters.suiteKey?.trim() ?? 'all',
  ] as const;
}

export function evalScorecardQueryKey(orgId: string, scorecardId: string) {
  return [...evalScorecardsRootQueryKey(orgId), 'detail', scorecardId] as const;
}

export function listEvalScorecards(
  orgId: string,
  filters: EvalScorecardFilters = {},
): Promise<EvalScorecardsResponse> {
  return apiJson<EvalScorecardsResponse>(
    `${scorecardsBase(orgId)}${scorecardQueryString(filters)}`,
  );
}

export function getEvalScorecard(orgId: string, scorecardId: string): Promise<EvalScorecard> {
  return apiJson<EvalScorecard>(`${scorecardsBase(orgId)}/${encodeURIComponent(scorecardId)}`);
}

export function publishEvalScorecard(
  orgId: string,
  benchId: string,
  body: PublishEvalScorecardBody = {},
): Promise<PublishEvalScorecardResponse> {
  return apiJson<PublishEvalScorecardResponse>(
    `${evalBase(orgId)}/${encodeURIComponent(benchId)}/publish`,
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
  );
}

export function evalScorecardsQuery(orgId: string, filters: EvalScorecardFilters = {}) {
  return queryOptions({
    queryKey: evalScorecardsQueryKey(orgId, filters),
    queryFn: () => listEvalScorecards(orgId, filters),
    enabled: Boolean(orgId),
  });
}

export function evalScorecardQuery(orgId: string, scorecardId: string) {
  return queryOptions({
    queryKey: evalScorecardQueryKey(orgId, scorecardId),
    queryFn: () => getEvalScorecard(orgId, scorecardId),
    enabled: Boolean(orgId && scorecardId),
  });
}
