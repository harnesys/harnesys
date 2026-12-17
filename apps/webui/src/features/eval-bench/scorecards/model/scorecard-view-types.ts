import type { EvalJsonValue } from '@harnesys/contracts';

export type ScorecardJsonRecord = Record<string, EvalJsonValue>;

export interface ScorecardOutcomeCounts {
  passed: number;
  failed: number;
  runFailed: number;
  pending: number;
}

export interface ScorecardScoreStat {
  mean: number;
  median: number;
  stddev: number;
}

export interface ScorecardCostData {
  usd: number | null;
  known: number;
  total: number;
  basis: string;
}

export interface ScorecardAggregateData {
  trialCount: number | null;
  outcomeCounts: ScorecardOutcomeCounts | null;
  successRate: number | null;
  score: ScorecardScoreStat | null;
  cost: ScorecardCostData | null;
  stabilityFraction: number | null;
  consistentCases: number | null;
  casesWithRepeats: number | null;
  manifestStability: number | null;
  finalTextStability: number | null;
  flakyCaseCount: number;
}

export interface ScorecardCaseOutcome {
  caseId: string;
  title: string | null;
  passed: number;
  failed: number;
  runFailed: number;
  pending: number;
  passRate: number | null;
  stable: boolean | null;
}

export interface ScorecardFailureReason {
  code: string;
  count: number;
}

export interface ScorecardDeterminismData {
  seed: number | null;
  temperature: number | null;
  applied: boolean | null;
  note: string | null;
}

export interface ScorecardOriginData {
  kind: string;
  agentId: string | null;
  threadId: string | null;
  runId: string | null;
}

export interface ScorecardViewData {
  title: string;
  experimentTitle: string | null;
  suiteName: string | null;
  variantName: string | null;
  aggregate: ScorecardAggregateData;
  cases: ScorecardCaseOutcome[];
  failureReasons: ScorecardFailureReason[];
  determinism: ScorecardDeterminismData | null;
  origin: ScorecardOriginData | null;
  warnings: string[];
  reportRef: string | null;
  payloadRecord: ScorecardJsonRecord | null;
}
