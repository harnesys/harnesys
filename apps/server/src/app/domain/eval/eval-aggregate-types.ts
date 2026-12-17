import type {
  EvalAggregateView,
  EvalDiagnosisHint,
  EvalFlakyCaseSummary,
  EvalIsolationKind,
  EvalParticipant,
  EvalRun,
  EvalTrialArtifact,
  EvalTrialScoreSummary,
} from '@harnesys/contracts';
import type { EvalTrialRecord } from './eval-bench.ts';

export type EvalTrialOutcome = 'passed' | 'failed' | 'run_failed' | 'pending';

export interface EvalAggregateTrialInput {
  trial: EvalTrialRecord;
  latestRun: EvalRun | null;
  score: EvalTrialScoreSummary;
  artifacts: readonly EvalTrialArtifact[];
}

export interface EvalAggregateParticipantInput {
  participant: EvalParticipant;
  isolation: EvalIsolationKind;
  trials: readonly EvalAggregateTrialInput[];
}

export interface EvalAggregateBuildResult {
  aggregates: EvalAggregateView[];
  hints: EvalDiagnosisHint[];
  flakyCases: EvalFlakyCaseSummary[];
}

export interface NumericDistribution {
  mean: number;
  median: number;
  stddev: number;
}

export interface MetricStat {
  mean: number | null;
  median: number | null;
  stddev: number | null;
  count: number;
}

export interface StabilityCase {
  caseId: string;
  outcomes: {
    passed: number;
    failed: number;
    runFailed: number;
    pending: number;
  };
  passRate: number | null;
  passVariance: number | null;
  stable: boolean;
}
