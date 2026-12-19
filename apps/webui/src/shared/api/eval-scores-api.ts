import type {
  CreateEvalExperimentBody,
  EvalBenchSnapshot,
  EvalScoreView,
  EvalTrialScoreSummary,
  RecordHumanEvalScoreBody,
} from '@harnesys/contracts';
import { apiJson } from './client';
import { startEvalBench } from './eval-bench';

function evalLabBase(orgId: string): string {
  return `/api/orgs/${encodeURIComponent(orgId)}/evals`;
}

function evalBenchBase(orgId: string, benchId: string): string {
  return `${evalLabBase(orgId)}/${encodeURIComponent(benchId)}`;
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
  return apiJson<EvalTrialScoresResponse>(`${evalBenchBase(orgId, benchId)}/scores`);
}

export function gradeEvalTrial(
  orgId: string,
  benchId: string,
  trialId: string,
): Promise<GradeEvalTrialResponse> {
  return apiJson<GradeEvalTrialResponse>(`${evalBenchBase(orgId, benchId)}/grade`, {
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
    `${evalBenchBase(orgId, benchId)}/trials/${encodeURIComponent(trialId)}/scores`,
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
    `${evalBenchBase(orgId, benchId)}/trials/${encodeURIComponent(trialId)}/run`,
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
  const created = await apiJson<EvalBenchSnapshot>(`${evalLabBase(orgId)}/experiments`, {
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
