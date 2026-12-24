import type {
  EvalBench,
  EvalBenchStatus,
  EvalBenchSummary,
  EvalCaseLimits,
  EvalCaseWorkspace,
  EvalExperimentBudget,
  EvalExperimentOptions,
  EvalExperimentOrigin,
  EvalParticipant,
  EvalParticipantTarget,
  EvalPinnedSuite,
  EvalRun,
  EvalTurn,
  EvalVerdictOutcome,
} from '@harnesys/contracts';

export type {
  EvalBench,
  EvalBenchStatus,
  EvalBenchSummary,
  EvalCaseLimits,
  EvalCaseWorkspace,
  EvalCostBasis,
  EvalExperimentBudget,
  EvalExperimentOptions,
  EvalExperimentOrigin,
  EvalExternalRunnerInfo,
  EvalExternalUnavailableReason,
  EvalParticipant,
  EvalParticipantTarget,
  EvalParticipantView,
  EvalPinnedSuite,
  EvalRun,
  EvalRunError,
  EvalRunStats,
  EvalRunStatus,
  EvalRunView,
  EvalTerminalRunStatus,
  EvalVerdict,
  EvalVerdictOutcome,
} from '@harnesys/contracts';

export type EvalBenchSummaryRecord = EvalBenchSummary;

export interface EvalBenchAggregate {
  bench: EvalBench;
  participants: EvalParticipant[];
  runs: EvalRun[];
  lastEventSeq: number;
  variantHashes?: Record<string, string>;
}

export interface CreateEvalBenchInput {
  id: string;
  title: string;
  prompt: string;
  createdByUserId: string;
  createdAt: string;
  repeatCount?: number;
  suite?: EvalPinnedSuite | null;
  options?: EvalExperimentOptions;
  budget?: EvalExperimentBudget;
  origin?: EvalExperimentOrigin;
  iterationOfBenchId?: string | null;
}

export interface UpdateEvalBenchInput {
  title?: string;
  prompt?: string;
  updatedAt: string;
}

export interface AddEvalParticipantInput {
  id: string;
  target: EvalParticipantTarget;
  label: string;
  createdAt: string;
}

export interface UpdateEvalParticipantInput {
  target: EvalParticipantTarget;
  label: string;
}

export interface EvalVerdictDraft {
  outcome: EvalVerdictOutcome;
  winnerParticipantId: string | null;
  notes: string;
}

export interface EvalVerdictInput extends EvalVerdictDraft {
  updatedAt: string;
}

export interface AllocateEvalAttemptResult {
  snapshot: EvalBenchAggregate;
  runId: string;
}

export interface SettleEvalRunResult {
  run: EvalRun;
  benchStatus: EvalBenchStatus;
}

export interface EvalTrialRecord {
  orgId: string;
  id: string;
  benchId: string;
  participantId: string;
  caseId: string;
  repeatIndex: number;
  createdAt: string;
}

export interface EvalExperimentPlanCase {
  id: string;
  prompt?: string;
  turns?: EvalTurn[];
}

export interface CreateEvalExperimentPlanInput {
  now: string;
  cases: readonly EvalExperimentPlanCase[];
  repeatCount: number;
  participantIds?: readonly string[];
  rerun?: boolean;
}

export interface CreateEvalExperimentPlanResult {
  runIds: string[];
}

export interface DispatchQueuedEvalRunInput {
  now: string;
  maxConcurrency: number;
}

export interface DispatchedEvalRun {
  runId: string;
  trialId: string;
  prompt: string;
  turns: EvalTurn[];
  caseId: string;
  repeatIndex: number;
  workspace: EvalCaseWorkspace;
  limits: EvalCaseLimits | null;
}

export interface CancelEvalQueuedRunsFilter {
  participantId?: string;
  trialId?: string;
}

export type EvalQueuedCancelCode = 'cancelled_by_user' | 'budget_exceeded' | 'server_restarted';

export interface AllocateEvalTrialAttemptResult {
  snapshot: EvalBenchAggregate;
  runId: string;
}

export interface EvalExperimentCostSummary {
  knownCostUsd: number;
  hasUnavailableCost: boolean;
}
