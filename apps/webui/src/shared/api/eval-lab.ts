import type {
  CreateEvalExperimentBody,
  CreateEvalVariantBody,
  EvalBenchSnapshot,
  EvalPresetView,
  EvalScoreView,
  EvalSuiteArtifact,
  EvalSuiteDefinition,
  EvalSuiteSummary,
  EvalSuiteVersion,
  EvalSuiteView,
  EvalTrialScoreSummary,
  EvalVariantDiff,
  EvalVariantListResponse,
  EvalVariantView,
  PromoteEvalVariantBody,
  PromoteEvalVariantResponse,
  RecordHumanEvalScoreBody,
} from '@harnesys/contracts';
import { queryOptions } from '@tanstack/react-query';
import { apiJson } from './client';
import { startEvalBench } from './eval-bench';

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

function benchBase(orgId: string, benchId: string): string {
  return `${evalBase(orgId)}/${encodeURIComponent(benchId)}`;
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

export function exportEvalSuite(orgId: string, suiteId: string): Promise<EvalSuiteArtifact> {
  return apiJson<EvalSuiteArtifact>(`${suiteBase(orgId, suiteId)}/export`);
}

export function deleteEvalSuite(orgId: string, suiteId: string): Promise<{ ok: true }> {
  return apiJson<{ ok: true }>(suiteBase(orgId, suiteId), { method: 'DELETE' });
}

export interface EvalTrialScoresView {
  trialId: string;
  participantId: string;
  caseId: string;
  repeatIndex: number;
  runId: string | null;
  scores: EvalScoreView[];
  summary: EvalTrialScoreSummary;
}

export interface EvalTrialScoresResponse {
  benchId: string;
  trials: EvalTrialScoresView[];
}

export interface GradeEvalTrialResponse {
  benchId: string;
  gradedCount: number;
  skippedCount: number;
  results: Array<{
    trialId: string;
    graded: boolean;
  }>;
}

export function getEvalBenchScores(
  orgId: string,
  benchId: string,
): Promise<EvalTrialScoresResponse> {
  return apiJson<EvalTrialScoresResponse>(`${benchBase(orgId, benchId)}/scores`);
}

export function gradeEvalTrial(
  orgId: string,
  benchId: string,
  trialId: string,
): Promise<GradeEvalTrialResponse> {
  return apiJson<GradeEvalTrialResponse>(`${benchBase(orgId, benchId)}/grade`, {
    method: 'POST',
    body: JSON.stringify({ trialId }),
  });
}

export function recordHumanEvalScore(
  orgId: string,
  benchId: string,
  trialId: string,
  body: RecordHumanEvalScoreBody,
): Promise<EvalTrialScoresResponse> {
  return apiJson<EvalTrialScoresResponse>(
    `${benchBase(orgId, benchId)}/trials/${encodeURIComponent(trialId)}/scores`,
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
  );
}

export function runEvalTrial(
  orgId: string,
  benchId: string,
  trialId: string,
): Promise<EvalBenchSnapshot> {
  return apiJson<EvalBenchSnapshot>(
    `${benchBase(orgId, benchId)}/trials/${encodeURIComponent(trialId)}/run`,
    { method: 'POST' },
  );
}

export class EvalExperimentSetupError extends Error {
  benchId: string;

  constructor(benchId: string, message: string) {
    super(message);
    this.name = 'EvalExperimentSetupError';
    this.benchId = benchId;
  }
}

export async function createLabExperiment(
  orgId: string,
  body: CreateEvalExperimentBody,
): Promise<EvalBenchSnapshot> {
  const created = await apiJson<EvalBenchSnapshot>(`${evalBase(orgId)}/experiments`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  try {
    return await startEvalBench(orgId, created.bench.id);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Request failed';
    throw new EvalExperimentSetupError(created.bench.id, message);
  }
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
