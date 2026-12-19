import type {
  AddEvalParticipantInput,
  AllocateEvalAttemptResult,
  AllocateEvalTrialAttemptResult,
  CancelEvalQueuedRunsFilter,
  CreateEvalBenchInput,
  CreateEvalExperimentPlanInput,
  CreateEvalExperimentPlanResult,
  DispatchedEvalRun,
  DispatchQueuedEvalRunInput,
  EvalBenchAggregate,
  EvalBenchSummaryRecord,
  EvalExperimentCostSummary,
  EvalQueuedCancelCode,
  EvalRun,
  EvalTrialRecord,
  EvalVerdictInput,
  SettleEvalRunResult,
  UpdateEvalBenchInput,
  UpdateEvalParticipantInput,
} from './eval-bench.ts';
import type { AppendEvalEventInput, EvalEventFrame, EvalRunSettlement } from './eval-events.ts';
import type { EvalRunLink } from './eval-runner.port.ts';

export abstract class EvalRepositoryPort {
  abstract listBenches(
    orgId: string,
    options?: { includeArchived?: boolean },
  ): Promise<EvalBenchSummaryRecord[]>;
  abstract getBenchAggregate(orgId: string, benchId: string): Promise<EvalBenchAggregate | null>;
  abstract createBench(orgId: string, input: CreateEvalBenchInput): Promise<EvalBenchAggregate>;
  abstract updateBench(
    orgId: string,
    benchId: string,
    input: UpdateEvalBenchInput,
  ): Promise<EvalBenchAggregate>;
  abstract setBenchArchived(
    orgId: string,
    benchId: string,
    archived: boolean,
  ): Promise<EvalBenchAggregate>;
  abstract resetBench(orgId: string, benchId: string): Promise<EvalBenchAggregate>;
  abstract addParticipant(
    orgId: string,
    benchId: string,
    input: AddEvalParticipantInput,
  ): Promise<EvalBenchAggregate>;
  abstract removeParticipant(
    orgId: string,
    benchId: string,
    participantId: string,
  ): Promise<EvalBenchAggregate>;
  abstract updateParticipant(
    orgId: string,
    benchId: string,
    participantId: string,
    input: UpdateEvalParticipantInput,
  ): Promise<EvalBenchAggregate>;
  abstract allocateAttempt(
    orgId: string,
    benchId: string,
    participantId: string,
  ): Promise<AllocateEvalAttemptResult>;
  abstract claimRun(orgId: string, runId: string, startedAt: string): Promise<EvalRun | null>;
  abstract linkRun(orgId: string, runId: string, link: EvalRunLink): Promise<void>;
  abstract settleRun(
    orgId: string,
    runId: string,
    settlement: EvalRunSettlement,
  ): Promise<SettleEvalRunResult | null>;
  abstract appendEvent(
    orgId: string,
    benchId: string,
    input: AppendEvalEventInput,
  ): Promise<EvalEventFrame>;
  abstract listEventsAfter(
    orgId: string,
    benchId: string,
    afterSeq: number,
    limit: number,
  ): Promise<EvalEventFrame[]>;
  abstract setVerdict(
    orgId: string,
    benchId: string,
    verdict: EvalVerdictInput,
  ): Promise<EvalBenchAggregate>;
  abstract deleteBench(orgId: string, benchId: string): Promise<void>;
  abstract recoverOrphanRuns(orgId: string): Promise<number>;
  abstract getTrials(orgId: string, benchId: string): Promise<EvalTrialRecord[]>;
  abstract createExperimentPlan(
    orgId: string,
    benchId: string,
    input: CreateEvalExperimentPlanInput,
  ): Promise<CreateEvalExperimentPlanResult>;
  abstract dispatchQueuedRun(
    orgId: string,
    benchId: string,
    input: DispatchQueuedEvalRunInput,
  ): Promise<DispatchedEvalRun | null>;
  abstract cancelQueuedRuns(
    orgId: string,
    benchId: string,
    filter: CancelEvalQueuedRunsFilter | null,
    code: EvalQueuedCancelCode,
  ): Promise<number>;
  abstract allocateTrialAttempt(
    orgId: string,
    benchId: string,
    trialId: string,
  ): Promise<AllocateEvalTrialAttemptResult>;
  abstract summarizeExperimentCost(
    orgId: string,
    benchId: string,
  ): Promise<EvalExperimentCostSummary>;
  abstract markExperimentCostCapUnverified(orgId: string, benchId: string): Promise<void>;
}
