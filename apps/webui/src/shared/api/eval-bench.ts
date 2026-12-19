import type {
  AddEvalParticipantBody,
  CreateEvalBenchBody,
  CreateEvalExperimentBody,
  EvalBenchListResponse,
  EvalBenchResult,
  EvalBenchSnapshot,
  EvalExternalRunnersResponse,
  EvalParticipantTarget,
  EvalRunnerModelInfo,
  EvalRunnerModelsResponse,
  SetEvalVerdictBody,
} from '@harnesys/contracts';
import { queryOptions } from '@tanstack/react-query';
import { apiJson } from './client';

const EVAL_BENCH_QUERY_KEY = ['eval-benches'] as const;

function evalBase(orgId: string): string {
  return `/api/orgs/${encodeURIComponent(orgId)}/evals`;
}

function benchBase(orgId: string, benchId: string): string {
  return `${evalBase(orgId)}/${encodeURIComponent(benchId)}`;
}

export function evalBenchesQueryKey(orgId: string, includeArchived = false) {
  return [
    ...EVAL_BENCH_QUERY_KEY,
    'list',
    orgId,
    ...(includeArchived ? ['archived'] : []),
  ] as const;
}

export function evalBenchQueryKey(orgId: string, benchId: string) {
  return [...EVAL_BENCH_QUERY_KEY, 'bench', orgId, benchId] as const;
}

export function evalRunnersQueryKey(orgId: string) {
  return [...EVAL_BENCH_QUERY_KEY, 'runners', orgId] as const;
}

export function evalRunnerModelsQueryKey(orgId: string, runnerId: string) {
  return [...EVAL_BENCH_QUERY_KEY, 'runner-models', orgId, runnerId] as const;
}

export type EvalRunnerModelOption = EvalRunnerModelInfo;
export type { EvalRunnerModelsResponse };

export function evalResultQueryKey(orgId: string, benchId: string) {
  return [...EVAL_BENCH_QUERY_KEY, 'result', orgId, benchId] as const;
}

export interface ListEvalBenchesOptions {
  includeArchived?: boolean;
}

export function listEvalBenches(
  orgId: string,
  options: ListEvalBenchesOptions = {},
): Promise<EvalBenchListResponse> {
  const query = options.includeArchived ? '?includeArchived=true' : '';
  return apiJson<EvalBenchListResponse>(`${evalBase(orgId)}${query}`);
}

export function getEvalBench(orgId: string, benchId: string): Promise<EvalBenchSnapshot> {
  return apiJson<EvalBenchSnapshot>(benchBase(orgId, benchId));
}

export function listEvalRunners(orgId: string): Promise<EvalExternalRunnersResponse> {
  return apiJson<EvalExternalRunnersResponse>(`${evalBase(orgId)}/runners`);
}

export function listEvalRunnerModels(
  orgId: string,
  runnerId: string,
): Promise<EvalRunnerModelsResponse> {
  return apiJson<EvalRunnerModelsResponse>(
    `${evalBase(orgId)}/runners/${encodeURIComponent(runnerId)}/models`,
  );
}

export function getEvalResult(orgId: string, benchId: string): Promise<EvalBenchResult> {
  return apiJson<EvalBenchResult>(`${benchBase(orgId, benchId)}/result`);
}

export function createEvalBench(
  orgId: string,
  body: CreateEvalBenchBody,
): Promise<EvalBenchSnapshot> {
  return apiJson<EvalBenchSnapshot>(evalBase(orgId), {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function createEvalExperimentDraft(
  orgId: string,
  body: CreateEvalExperimentBody,
): Promise<EvalBenchSnapshot> {
  return apiJson<EvalBenchSnapshot>(`${evalBase(orgId)}/experiments`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export interface PatchEvalBenchBody {
  title?: string;
  prompt?: string;
}

export function patchEvalBench(
  orgId: string,
  benchId: string,
  body: PatchEvalBenchBody,
): Promise<EvalBenchSnapshot> {
  return apiJson<EvalBenchSnapshot>(benchBase(orgId, benchId), {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function setEvalBenchArchived(
  orgId: string,
  benchId: string,
  archived: boolean,
): Promise<EvalBenchSnapshot> {
  const action = archived ? 'archive' : 'unarchive';
  return apiJson<EvalBenchSnapshot>(`${benchBase(orgId, benchId)}/${action}`, {
    method: 'PATCH',
  });
}

export function deleteEvalBench(orgId: string, benchId: string): Promise<{ ok: true }> {
  return apiJson<{ ok: true }>(benchBase(orgId, benchId), { method: 'DELETE' });
}

export function addEvalParticipant(
  orgId: string,
  benchId: string,
  body: AddEvalParticipantBody,
): Promise<EvalBenchSnapshot> {
  return apiJson<EvalBenchSnapshot>(`${benchBase(orgId, benchId)}/participants`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function patchEvalParticipant(
  orgId: string,
  benchId: string,
  participantId: string,
  body: { target: EvalParticipantTarget },
): Promise<EvalBenchSnapshot> {
  return apiJson<EvalBenchSnapshot>(
    `${benchBase(orgId, benchId)}/participants/${encodeURIComponent(participantId)}`,
    { method: 'PATCH', body: JSON.stringify(body) },
  );
}

export function removeEvalParticipant(
  orgId: string,
  benchId: string,
  participantId: string,
): Promise<EvalBenchSnapshot> {
  return apiJson<EvalBenchSnapshot>(
    `${benchBase(orgId, benchId)}/participants/${encodeURIComponent(participantId)}`,
    { method: 'DELETE' },
  );
}

export function startEvalBench(orgId: string, benchId: string): Promise<EvalBenchSnapshot> {
  return apiJson<EvalBenchSnapshot>(`${benchBase(orgId, benchId)}/start`, { method: 'POST' });
}

export function rerunEvalBench(orgId: string, benchId: string): Promise<EvalBenchSnapshot> {
  return apiJson<EvalBenchSnapshot>(`${benchBase(orgId, benchId)}/rerun`, { method: 'POST' });
}

export function duplicateEvalBench(orgId: string, benchId: string): Promise<EvalBenchSnapshot> {
  return apiJson<EvalBenchSnapshot>(`${benchBase(orgId, benchId)}/duplicate`, { method: 'POST' });
}

export function runEvalParticipant(
  orgId: string,
  benchId: string,
  participantId: string,
): Promise<EvalBenchSnapshot> {
  return apiJson<EvalBenchSnapshot>(
    `${benchBase(orgId, benchId)}/participants/${encodeURIComponent(participantId)}/run`,
    { method: 'POST' },
  );
}

export function cancelEvalParticipant(
  orgId: string,
  benchId: string,
  participantId: string,
): Promise<EvalBenchSnapshot> {
  return apiJson<EvalBenchSnapshot>(
    `${benchBase(orgId, benchId)}/participants/${encodeURIComponent(participantId)}/cancel`,
    { method: 'POST' },
  );
}

export function cancelEvalBench(orgId: string, benchId: string): Promise<EvalBenchSnapshot> {
  return apiJson<EvalBenchSnapshot>(`${benchBase(orgId, benchId)}/cancel`, { method: 'POST' });
}

export function resetEvalBench(orgId: string, benchId: string): Promise<EvalBenchSnapshot> {
  return apiJson<EvalBenchSnapshot>(`${benchBase(orgId, benchId)}/reset`, { method: 'POST' });
}

export function setEvalVerdict(
  orgId: string,
  benchId: string,
  body: SetEvalVerdictBody,
): Promise<EvalBenchSnapshot> {
  return apiJson<EvalBenchSnapshot>(`${benchBase(orgId, benchId)}/verdict`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export function evalStreamUrl(
  orgId: string,
  benchId: string,
  fromSeq?: number,
  nonce?: number,
): string {
  const base = `${benchBase(orgId, benchId)}/events`;
  const params = new URLSearchParams();
  if (fromSeq !== undefined) {
    params.set('fromSeq', String(fromSeq));
  }
  if (nonce !== undefined) {
    params.set('stream', String(nonce));
  }
  const query = params.toString();
  return query.length > 0 ? `${base}?${query}` : base;
}

export function evalBenchesQuery(orgId: string, options: ListEvalBenchesOptions = {}) {
  const includeArchived = options.includeArchived === true;
  return queryOptions({
    queryKey: evalBenchesQueryKey(orgId, includeArchived),
    queryFn: () => listEvalBenches(orgId, { includeArchived }),
    enabled: Boolean(orgId),
  });
}

export function evalBenchQuery(orgId: string, benchId: string) {
  return queryOptions({
    queryKey: evalBenchQueryKey(orgId, benchId),
    queryFn: () => getEvalBench(orgId, benchId),
    enabled: Boolean(orgId && benchId),
  });
}

export function evalRunnersQuery(orgId: string) {
  return queryOptions({
    queryKey: evalRunnersQueryKey(orgId),
    queryFn: () => listEvalRunners(orgId),
    enabled: Boolean(orgId),
  });
}

export function evalRunnerModelsQuery(orgId: string, runnerId: string, enabled = true) {
  return queryOptions({
    queryKey: evalRunnerModelsQueryKey(orgId, runnerId),
    queryFn: () => listEvalRunnerModels(orgId, runnerId),
    enabled: Boolean(orgId && runnerId && enabled),
    retry: false,
  });
}

export function evalResultQuery(orgId: string, benchId: string) {
  return queryOptions({
    queryKey: evalResultQueryKey(orgId, benchId),
    queryFn: () => getEvalResult(orgId, benchId),
    enabled: Boolean(orgId && benchId),
  });
}
