import { EvalBenchSchema } from '@harnesys/contracts';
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
} from '../../domain/eval/eval-bench.ts';
import type {
  AppendEvalEventInput,
  EvalEventFrame,
  EvalRunSettlement,
} from '../../domain/eval/eval-events.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import type { EvalRunLink } from '../../domain/eval/eval-runner.port.ts';

export const TEST_ORG_ID = 'org-1';
export const TEST_BENCH_ID = '11111111-1111-4111-8111-111111111111';

export function evalBenchAggregate(lastEventSeq: number): EvalBenchAggregate {
  const bench = EvalBenchSchema.parse({
    id: TEST_BENCH_ID,
    orgId: TEST_ORG_ID,
    title: 'Test',
    prompt: 'Prompt',
    status: 'draft',
    nextEventSeq: lastEventSeq,
    verdict: {
      outcome: 'pending',
      winnerParticipantId: null,
      notes: '',
      updatedAt: null,
    },
    createdByUserId: 'user-1',
    createdAt: '2026-12-19T00:00:00.000Z',
    updatedAt: '2026-12-19T00:00:00.000Z',
    completedAt: null,
  });
  return { bench, participants: [], runs: [], lastEventSeq };
}

export class StubEvalRepository extends EvalRepositoryPort {
  override async listBenches(
    _orgId: string,
    _options?: { includeArchived?: boolean },
  ): Promise<EvalBenchSummaryRecord[]> {
    throw new Error('not used');
  }
  override async getBenchAggregate(
    _orgId: string,
    _benchId: string,
  ): Promise<EvalBenchAggregate | null> {
    throw new Error('not used');
  }
  override async createBench(
    _orgId: string,
    _input: CreateEvalBenchInput,
  ): Promise<EvalBenchAggregate> {
    throw new Error('not used');
  }
  override async updateBench(
    _orgId: string,
    _benchId: string,
    _input: UpdateEvalBenchInput,
  ): Promise<EvalBenchAggregate> {
    throw new Error('not used');
  }
  override async setBenchArchived(
    _orgId: string,
    _benchId: string,
    _archived: boolean,
  ): Promise<EvalBenchAggregate> {
    throw new Error('not used');
  }
  override async resetBench(_orgId: string, _benchId: string): Promise<EvalBenchAggregate> {
    throw new Error('not used');
  }
  override async addParticipant(
    _orgId: string,
    _benchId: string,
    _input: AddEvalParticipantInput,
  ): Promise<EvalBenchAggregate> {
    throw new Error('not used');
  }
  override async removeParticipant(
    _orgId: string,
    _benchId: string,
    _participantId: string,
  ): Promise<EvalBenchAggregate> {
    throw new Error('not used');
  }
  override async updateParticipant(
    _orgId: string,
    _benchId: string,
    _participantId: string,
    _input: UpdateEvalParticipantInput,
  ): Promise<EvalBenchAggregate> {
    throw new Error('not used');
  }
  override async allocateAttempt(
    _orgId: string,
    _benchId: string,
    _participantId: string,
  ): Promise<AllocateEvalAttemptResult> {
    throw new Error('not used');
  }
  override async claimRun(
    _orgId: string,
    _runId: string,
    _startedAt: string,
  ): Promise<EvalRun | null> {
    throw new Error('not used');
  }
  override async linkRun(_orgId: string, _runId: string, _link: EvalRunLink): Promise<void> {
    throw new Error('not used');
  }
  override async settleRun(
    _orgId: string,
    _runId: string,
    _settlement: EvalRunSettlement,
  ): Promise<SettleEvalRunResult | null> {
    throw new Error('not used');
  }
  override async appendEvent(
    _orgId: string,
    _benchId: string,
    _input: AppendEvalEventInput,
  ): Promise<EvalEventFrame> {
    throw new Error('not used');
  }
  override async listEventsAfter(
    _orgId: string,
    _benchId: string,
    _afterSeq: number,
    _limit: number,
  ): Promise<EvalEventFrame[]> {
    throw new Error('not used');
  }
  override async setVerdict(
    _orgId: string,
    _benchId: string,
    _verdict: EvalVerdictInput,
  ): Promise<EvalBenchAggregate> {
    throw new Error('not used');
  }
  override async deleteBench(_orgId: string, _benchId: string): Promise<void> {
    throw new Error('not used');
  }
  override async recoverOrphanRuns(_orgId: string): Promise<number> {
    throw new Error('not used');
  }
  override async getTrials(_orgId: string, _benchId: string): Promise<EvalTrialRecord[]> {
    throw new Error('not used');
  }
  override async createExperimentPlan(
    _orgId: string,
    _benchId: string,
    _input: CreateEvalExperimentPlanInput,
  ): Promise<CreateEvalExperimentPlanResult> {
    throw new Error('not used');
  }
  override async dispatchQueuedRun(
    _orgId: string,
    _benchId: string,
    _input: DispatchQueuedEvalRunInput,
  ): Promise<DispatchedEvalRun | null> {
    throw new Error('not used');
  }
  override async cancelQueuedRuns(
    _orgId: string,
    _benchId: string,
    _filter: CancelEvalQueuedRunsFilter | null,
    _code: EvalQueuedCancelCode,
  ): Promise<number> {
    throw new Error('not used');
  }
  override async allocateTrialAttempt(
    _orgId: string,
    _benchId: string,
    _trialId: string,
  ): Promise<AllocateEvalTrialAttemptResult> {
    throw new Error('not used');
  }
  override async summarizeExperimentCost(
    _orgId: string,
    _benchId: string,
  ): Promise<EvalExperimentCostSummary> {
    throw new Error('not used');
  }
  override async markExperimentCostCapUnverified(_orgId: string, _benchId: string): Promise<void> {
    throw new Error('not used');
  }
}
