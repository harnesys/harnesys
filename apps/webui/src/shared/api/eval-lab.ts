import type {
  CreateEvalVariantBody,
  EvalPresetView,
  EvalSuiteArtifact,
  EvalSuiteDefinition,
  EvalSuiteSummary,
  EvalSuiteVersion,
  EvalSuiteView,
  EvalVariantDiff,
  EvalVariantListResponse,
  EvalVariantView,
  PromoteEvalVariantBody,
  PromoteEvalVariantResponse,
} from '@harnesys/contracts';
import { queryOptions } from '@tanstack/react-query';
import { apiJson } from './client';
import { getEvalBenchScores } from './eval-scores-api';

export * from './eval-scores-api';

const EVAL_LAB_QUERY_KEY = ['eval-lab'] as const;

function evalBase(orgId: string): string {
  return `/api/orgs/${encodeURIComponent(orgId)}/evals`;
}

function variantBase(orgId: string, variantId?: string): string {
  const base = `${evalBase(orgId)}/variants`;
  return variantId ? `${base}/${encodeURIComponent(variantId)}` : base;
}

function suiteBase(orgId: string, suiteId?: string): string {
  const base = `${evalBase(orgId)}/suites`;
  return suiteId ? `${base}/${encodeURIComponent(suiteId)}` : base;
}

export function evalVariantsRootQueryKey(orgId: string) {
  return [...EVAL_LAB_QUERY_KEY, 'variants', orgId] as const;
}

export function evalVariantsQueryKey(orgId: string, sourceAgentId?: string) {
  return [...evalVariantsRootQueryKey(orgId), 'list', sourceAgentId ?? 'all'] as const;
}

export function evalVariantQueryKey(orgId: string, variantId: string) {
  return [...evalVariantsRootQueryKey(orgId), 'detail', variantId] as const;
}

export function evalVariantDiffQueryKey(orgId: string, variantId: string) {
  return [...evalVariantsRootQueryKey(orgId), 'diff', variantId] as const;
}

export function evalPresetsRootQueryKey(orgId: string) {
  return [...EVAL_LAB_QUERY_KEY, 'presets', orgId] as const;
}

export function evalSuitesRootQueryKey(orgId: string) {
  return [...EVAL_LAB_QUERY_KEY, 'suites', orgId] as const;
}

export function evalSuiteQueryKey(orgId: string, suiteId: string) {
  return [...evalSuitesRootQueryKey(orgId), 'detail', suiteId] as const;
}

export function evalBenchScoresQueryKey(orgId: string, benchId: string) {
  return [...EVAL_LAB_QUERY_KEY, 'bench-scores', orgId, benchId] as const;
}

export function listEvalVariants(
  orgId: string,
  sourceAgentId?: string,
): Promise<EvalVariantListResponse> {
  const query = sourceAgentId ? `?sourceAgentId=${encodeURIComponent(sourceAgentId)}` : '';
  return apiJson<EvalVariantListResponse>(`${variantBase(orgId)}${query}`);
}

export function getEvalVariant(orgId: string, variantId: string): Promise<EvalVariantView> {
  return apiJson<EvalVariantView>(variantBase(orgId, variantId));
}

export function getEvalVariantDiff(orgId: string, variantId: string): Promise<EvalVariantDiff> {
  return apiJson<EvalVariantDiff>(`${variantBase(orgId, variantId)}/diff`);
}

export function createEvalVariant(
  orgId: string,
  body: CreateEvalVariantBody,
): Promise<EvalVariantView> {
  return apiJson<EvalVariantView>(variantBase(orgId), {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function deleteEvalVariant(orgId: string, variantId: string): Promise<{ ok: true }> {
  return apiJson<{ ok: true }>(variantBase(orgId, variantId), { method: 'DELETE' });
}

export function promoteEvalVariant(
  orgId: string,
  variantId: string,
  body: PromoteEvalVariantBody,
): Promise<PromoteEvalVariantResponse> {
  return apiJson<PromoteEvalVariantResponse>(`${variantBase(orgId, variantId)}/promote`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export interface EvalPresetListResponse {
  items: EvalPresetView[];
}

export function listEvalPresets(orgId: string): Promise<EvalPresetListResponse> {
  return apiJson<EvalPresetListResponse>(`${suiteBase(orgId)}/presets`);
}

export interface EvalSuiteListResponse {
  items: EvalSuiteSummary[];
}

export interface EvalSuiteDetail {
  suite: EvalSuiteView;
  versions: EvalSuiteVersion[];
}

export interface CreateEvalSuiteBody {
  name: string;
  description: string;
  definition: EvalSuiteDefinition;
}

export interface ForkEvalPresetBody {
  presetKey: string;
  name: string;
}

export interface CreateEvalSuiteVersionBody {
  baseVersion: number;
  definition: EvalSuiteDefinition;
}

export function listEvalSuites(orgId: string): Promise<EvalSuiteListResponse> {
  return apiJson<EvalSuiteListResponse>(suiteBase(orgId));
}

export function getEvalSuite(orgId: string, suiteId: string): Promise<EvalSuiteDetail> {
  return apiJson<EvalSuiteDetail>(suiteBase(orgId, suiteId));
}

export function createEvalSuite(orgId: string, body: CreateEvalSuiteBody): Promise<EvalSuiteView> {
  return apiJson<EvalSuiteView>(suiteBase(orgId), {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function forkEvalPreset(orgId: string, body: ForkEvalPresetBody): Promise<EvalSuiteView> {
  return apiJson<EvalSuiteView>(`${suiteBase(orgId)}/from-preset`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function importEvalSuite(
  orgId: string,
  artifact: EvalSuiteArtifact,
): Promise<EvalSuiteView> {
  return apiJson<EvalSuiteView>(`${suiteBase(orgId)}/import`, {
    method: 'POST',
    body: JSON.stringify(artifact),
  });
}

export function createEvalSuiteVersion(
  orgId: string,
  suiteId: string,
  body: CreateEvalSuiteVersionBody,
): Promise<EvalSuiteVersion> {
  return apiJson<EvalSuiteVersion>(`${suiteBase(orgId, suiteId)}/versions`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function exportEvalSuite(
  orgId: string,
  suiteId: string,
  version?: number,
): Promise<EvalSuiteArtifact> {
  const query = version === undefined ? '' : `?version=${encodeURIComponent(String(version))}`;
  return apiJson<EvalSuiteArtifact>(`${suiteBase(orgId, suiteId)}/export${query}`);
}

export function duplicateEvalSuite(
  orgId: string,
  suiteId: string,
  name: string,
): Promise<EvalSuiteView> {
  return apiJson<EvalSuiteView>(`${suiteBase(orgId, suiteId)}/duplicate`, {
    method: 'POST',
    body: JSON.stringify({ name }),
  });
}

export function deleteEvalSuite(orgId: string, suiteId: string): Promise<{ ok: true }> {
  return apiJson<{ ok: true }>(suiteBase(orgId, suiteId), { method: 'DELETE' });
}

export function evalVariantsQuery(orgId: string, sourceAgentId?: string) {
  return queryOptions({
    queryKey: evalVariantsQueryKey(orgId, sourceAgentId),
    queryFn: () => listEvalVariants(orgId, sourceAgentId),
    enabled: Boolean(orgId),
  });
}

export function evalVariantQuery(orgId: string, variantId: string) {
  return queryOptions({
    queryKey: evalVariantQueryKey(orgId, variantId),
    queryFn: () => getEvalVariant(orgId, variantId),
    enabled: Boolean(orgId && variantId),
  });
}

export function evalVariantDiffQuery(orgId: string, variantId: string) {
  return queryOptions({
    queryKey: evalVariantDiffQueryKey(orgId, variantId),
    queryFn: () => getEvalVariantDiff(orgId, variantId),
    enabled: Boolean(orgId && variantId),
  });
}

export function evalPresetsQuery(orgId: string) {
  return queryOptions({
    queryKey: evalPresetsRootQueryKey(orgId),
    queryFn: () => listEvalPresets(orgId),
    enabled: Boolean(orgId),
  });
}

export function evalSuitesQuery(orgId: string) {
  return queryOptions({
    queryKey: evalSuitesRootQueryKey(orgId),
    queryFn: () => listEvalSuites(orgId),
    enabled: Boolean(orgId),
  });
}

export function evalSuiteQuery(orgId: string, suiteId: string) {
  return queryOptions({
    queryKey: evalSuiteQueryKey(orgId, suiteId),
    queryFn: () => getEvalSuite(orgId, suiteId),
    enabled: Boolean(orgId && suiteId),
  });
}

export function evalBenchScoresQuery(orgId: string, benchId: string, enabled: boolean) {
  return queryOptions({
    queryKey: evalBenchScoresQueryKey(orgId, benchId),
    queryFn: () => getEvalBenchScores(orgId, benchId),
    enabled: Boolean(orgId && benchId && enabled),
  });
}
