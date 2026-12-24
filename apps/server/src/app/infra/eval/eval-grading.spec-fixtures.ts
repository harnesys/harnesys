import {
  EvalBenchSchema,
  type EvalCriterion,
  type EvalEventFrame,
  EvalParticipantSchema,
  type EvalRun,
  EvalRunSchema,
  type EvalRunStats,
  type EvalScore,
  type EvalScoreDraft,
  type EvalStreamEvent,
} from '@harnesys/contracts';
import { EvalGradingService } from '../../application/eval/eval-grading.service.ts';
import {
  StubEvalRepository,
  TEST_BENCH_ID,
  TEST_ORG_ID,
} from '../../application/eval/eval-test.fixtures.ts';
import { EvalArtifactRepositoryPort } from '../../domain/eval/eval-artifact-repository.port.ts';
import type { EvalBenchAggregate, EvalTrialRecord } from '../../domain/eval/eval-bench.ts';
import { EvalCheckerPort } from '../../domain/eval/eval-checker.port.ts';
import type { EvalGradeContext, EvalGraderResult } from '../../domain/eval/eval-grader.port.ts';
import { EvalJudgePort } from '../../domain/eval/eval-judge.port.ts';
import { EvalScoreRepositoryPort } from '../../domain/eval/eval-score-repository.port.ts';
import { evaluateDeclarativeCriterion } from '../../infra/eval/local-eval-checker.rules.ts';

export { TEST_BENCH_ID, TEST_ORG_ID };

export const PARTICIPANT_ID = '22222222-2222-4222-8222-222222222222';
export const TRIAL_ID = '33333333-3333-4333-8333-333333333333';
export const RUN_ID = '44444444-4444-4444-8444-444444444444';
export const AGENT_ID = '55555555-5555-4555-8555-555555555555';
export const STAMP = '2026-12-24T10:00:00.000Z';

export function stats(overrides: Partial<EvalRunStats> = {}): EvalRunStats {
  return {
    wallTimeMs: 100,
    steps: 1,
    toolCalls: 0,
    toolErrors: 0,
    inputTokens: 10,
    outputTokens: 5,
    cacheReadTokens: null,
    cacheWriteTokens: null,
    reasoningTokens: null,
    costUsd: 0.01,
    costBasis: 'actual',
    ...overrides,
  };
}

export function frame(seq: number, event: EvalStreamEvent, runId = RUN_ID): EvalEventFrame {
  return {
    seq,
    benchId: TEST_BENCH_ID,
    participantId: PARTICIPANT_ID,
    runId,
    trialId: TRIAL_ID,
    caseId: 'case-1',
    repeatIndex: 1,
    at: STAMP,
    event,
    runStats: stats(),
  };
}

export function benchWithCriteria(criteria: EvalCriterion[]) {
  return EvalBenchSchema.parse({
    id: TEST_BENCH_ID,
    orgId: TEST_ORG_ID,
    title: 'Memory budget bench',
    prompt: 'Fallback prompt',
    status: 'completed',
    nextEventSeq: 0,
    verdict: { outcome: 'pending', winnerParticipantId: null, notes: '', updatedAt: null },
    createdByUserId: 'user-1',
    createdAt: STAMP,
    updatedAt: STAMP,
    completedAt: STAMP,
    suite: {
      suiteKey: 'memory-budget',
      suiteId: null,
      version: 1,
      hash: `v1:${'a'.repeat(64)}`,
      definition: {
        schemaVersion: 1,
        name: 'Memory budget suite',
        description: '',
        tags: [],
        defaultRepeats: 1,
        scoring: { passRule: 'all_required', precedence: ['human', 'checker', 'judge'] },
        requirements: {},
        cases: [
          {
            id: 'case-1',
            title: 'Case',
            prompt: 'Remember the city',
            workspace: { kind: 'none' },
            criteria,
            tags: [],
          },
        ],
      },
    },
  });
}

export function runOf(overrides: Partial<EvalRun> = {}): EvalRun {
  return EvalRunSchema.parse({
    id: RUN_ID,
    orgId: TEST_ORG_ID,
    benchId: TEST_BENCH_ID,
    participantId: PARTICIPANT_ID,
    attempt: 1,
    status: 'completed',
    prompt: 'Remember the city',
    trialId: TRIAL_ID,
    caseId: 'case-1',
    repeatIndex: 1,
    startedAt: STAMP,
    endedAt: STAMP,
    wallTimeMs: 100,
    stats: stats(),
    finalText: 'closing report',
    error: null,
    threadId: null,
    threadRunId: null,
    createdAt: STAMP,
    ...overrides,
  });
}

export class CapturingChecker extends EvalCheckerPort {
  readonly contexts: EvalGradeContext[] = [];
  override async check(input: EvalGradeContext): Promise<EvalGraderResult[]> {
    this.contexts.push(input);
    const results: EvalGraderResult[] = [];
    for (const criterion of input.criteria) {
      if (criterion.kind !== 'judge' && criterion.kind !== 'command') {
        results.push(await evaluateDeclarativeCriterion(input, criterion));
      }
    }
    return results;
  }
}

export class MemoryScores extends EvalScoreRepositoryPort {
  readonly existing: EvalScore[] = [];
  readonly appended: EvalScoreDraft[] = [];
  override async appendScores(
    orgId: string,
    benchId: string,
    trialId: string,
    runId: string,
    scores: readonly EvalScoreDraft[],
  ): Promise<EvalScore[]> {
    this.appended.push(...scores);
    return scores.map((score, index) => ({
      ...score,
      id: `score-${index + 1}`,
      orgId,
      benchId,
      participantId: PARTICIPANT_ID,
      trialId,
      runId,
      caseId: 'case-1',
      repeatIndex: 1,
      createdAt: STAMP,
    }));
  }
  override async listScores(_orgId: string, _benchId: string): Promise<EvalScore[]> {
    return this.existing;
  }
  override async listTrialIds(): Promise<string[]> {
    return [];
  }
}

export class NoopArtifacts extends EvalArtifactRepositoryPort {
  override async persist(): Promise<void> {}
  override async listArtifacts(): Promise<never[]> {
    return [];
  }
}

export class NoopJudge extends EvalJudgePort {
  override async judge(): Promise<EvalGraderResult[]> {
    return [];
  }
}

export function makeGrading(input: {
  criteria: EvalCriterion[];
  run: EvalRun;
  events: EvalEventFrame[];
}) {
  const bench = benchWithCriteria(input.criteria);
  const participant = EvalParticipantSchema.parse({
    id: PARTICIPANT_ID,
    orgId: TEST_ORG_ID,
    benchId: TEST_BENCH_ID,
    position: 0,
    target: { kind: 'agent', agentId: AGENT_ID },
    label: 'Agent',
    createdAt: STAMP,
  });
  const aggregate: EvalBenchAggregate = {
    bench,
    participants: [participant],
    runs: [input.run],
    lastEventSeq: input.events.length,
  };
  const trial: EvalTrialRecord = {
    orgId: TEST_ORG_ID,
    id: TRIAL_ID,
    benchId: TEST_BENCH_ID,
    participantId: PARTICIPANT_ID,
    caseId: 'case-1',
    repeatIndex: 1,
    createdAt: STAMP,
  };
  class Repository extends StubEvalRepository {
    override async getBenchAggregate(): Promise<EvalBenchAggregate> {
      return aggregate;
    }
    override async getTrials(): Promise<EvalTrialRecord[]> {
      return [trial];
    }
    override async listEventsAfter(
      _orgId: string,
      _benchId: string,
      afterSeq: number,
      limit: number,
    ): Promise<EvalEventFrame[]> {
      return input.events.filter((item) => item.seq > afterSeq).slice(0, limit);
    }
  }
  const checker = new CapturingChecker();
  const scores = new MemoryScores();
  const logger = { child: () => logger, warn: () => undefined };
  const service = new EvalGradingService(
    new Repository(),
    scores,
    new NoopArtifacts(),
    checker,
    new NoopJudge(),
    logger as never,
  );
  return { service, checker, scores, repository: new Repository(), bench };
}

export const CRITERIA: EvalCriterion[] = [
  { id: 'limits', kind: 'limits', maxSteps: 1 },
  { id: 'text', kind: 'text_contains', value: 'closing' },
  { id: 'memory', kind: 'memory_has', key: 'city', scope: 'long' },
];
