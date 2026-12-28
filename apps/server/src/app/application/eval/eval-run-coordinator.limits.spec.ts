import { describe, expect, test } from 'bun:test';
import type { EvalCaseLimits, EvalRun } from '@harnesys/contracts';
import { EvalEventHubPort } from '../../domain/eval/eval-event-hub.port.ts';
import type {
  AppendEvalEventInput,
  EvalEventFrame,
  EvalRunSettlement,
  EvalStreamEvent,
} from '../../domain/eval/eval-events.ts';
import {
  type EvalCancelReason,
  type EvalRunnerHandle,
  EvalRunnerPort,
} from '../../domain/eval/eval-runner.port.ts';
import { EvalRunCoordinator } from './eval-run-coordinator.ts';
import type { EvalExperimentRunStartRequest } from './eval-snapshot.ts';
import { StubEvalRepository, TEST_BENCH_ID, TEST_ORG_ID } from './eval-test.fixtures.ts';
import {
  EvalTrialLifecycleService,
  type FinishEvalRunLifecycleInput,
} from './eval-trial-lifecycle.service.ts';

const RUN_ID = '33333333-3333-4333-8333-333333333333';
const PARTICIPANT_ID = '22222222-2222-4222-8222-222222222222';
const AGENT_ID = '44444444-4444-4444-8444-444444444444';

function baseRun(): EvalRun {
  return {
    id: RUN_ID,
    orgId: TEST_ORG_ID,
    benchId: TEST_BENCH_ID,
    participantId: PARTICIPANT_ID,
    attempt: 1,
    status: 'pending',
    prompt: 'limit prompt',
    trialId: null,
    caseId: null,
    repeatIndex: 1,
    startedAt: null,
    endedAt: null,
    wallTimeMs: null,
    stats: {
      wallTimeMs: null,
      steps: 0,
      toolCalls: 0,
      toolErrors: 0,
      inputTokens: null,
      outputTokens: null,
      cacheReadTokens: null,
      cacheWriteTokens: null,
      reasoningTokens: null,
      costUsd: null,
      costBasis: 'unavailable',
    },
    finalText: null,
    error: null,
    threadId: null,
    threadRunId: null,
    createdAt: '2026-12-19T00:00:00.000Z',
  };
}

function usageEvent(costUsd: number): EvalStreamEvent {
  return {
    type: 'usage',
    inputTokens: 10,
    outputTokens: 5,
    cacheReadTokens: null,
    cacheWriteTokens: null,
    reasoningTokens: null,
    costUsd,
    costBasis: 'actual',
  };
}

async function runLimitGuard(
  limits: EvalCaseLimits,
  usageCosts: number[],
  terminal?: EvalStreamEvent,
): Promise<{ settlement: EvalRunSettlement; cancelReason: EvalCancelReason | null }> {
  let resolveSettled!: (settlement: EvalRunSettlement) => void;
  const settled = new Promise<EvalRunSettlement>((resolve) => {
    resolveSettled = resolve;
  });
  class Repository extends StubEvalRepository {
    private seq = 0;
    override async claimRun(
      _orgId: string,
      _runId: string,
      startedAt: string,
    ): Promise<EvalRun | null> {
      return { ...baseRun(), status: 'running', startedAt };
    }
    override async appendEvent(
      _orgId: string,
      _benchId: string,
      input: AppendEvalEventInput,
    ): Promise<EvalEventFrame> {
      this.seq += 1;
      return {
        seq: this.seq,
        benchId: TEST_BENCH_ID,
        participantId: PARTICIPANT_ID,
        runId: RUN_ID,
        at: input.at,
        event: input.event,
        runStats: input.runStats,
      };
    }
    override async settleRun(_orgId: string, _runId: string, settlement: EvalRunSettlement) {
      resolveSettled(settlement);
      return {
        run: { ...baseRun(), status: settlement.status, finalText: settlement.finalText },
        benchStatus: 'running' as const,
      };
    }
  }
  let releaseGate!: () => void;
  const gate = new Promise<void>((resolve) => {
    releaseGate = resolve;
  });
  let cancelReason: EvalCancelReason | null = null;
  const handle: EvalRunnerHandle = {
    events: (async function* (): AsyncGenerator<EvalStreamEvent> {
      yield { type: 'text.delta', text: 'partial answer' };
      for (const cost of usageCosts) {
        yield usageEvent(cost);
      }
      if (terminal !== undefined) {
        yield terminal;
        return;
      }
      await gate;
    })(),
    linkage: (async function* () {})(),
    cancel: async (reason) => {
      cancelReason ??= reason;
      releaseGate();
    },
  };
  class FakeRunner extends EvalRunnerPort {
    override async listExternalRunners() {
      return [];
    }
    override async start(): Promise<EvalRunnerHandle> {
      return handle;
    }
  }
  const runner = new FakeRunner();
  class FakeHub extends EvalEventHubPort {
    publish(): void {}
    subscribe(): never {
      throw new Error('not used');
    }
    publishChange(): void {}
    subscribeChanges(): never {
      throw new Error('not used');
    }
    closeAll(): void {}
  }
  const hub = new FakeHub();
  const lifecycle = Object.assign(Object.create(EvalTrialLifecycleService.prototype), {
    prepareRun: async (request: EvalExperimentRunStartRequest) => request,
    finishRun: async (_input: FinishEvalRunLifecycleInput) => undefined,
  }) as EvalTrialLifecycleService;
  const log = {
    child: () => log,
    warn: () => undefined,
  };
  const coordinator = new EvalRunCoordinator(
    new Repository(),
    runner,
    hub,
    lifecycle,
    log as never,
  );
  await coordinator.startRun({
    orgId: TEST_ORG_ID,
    benchId: TEST_BENCH_ID,
    participantId: PARTICIPANT_ID,
    runId: RUN_ID,
    attempt: 1,
    prompt: 'limit prompt',
    turns: [{ role: 'user', text: 'limit prompt' }],
    limits,
    timeoutMs: 60_000,
    principal: {
      kind: 'user',
      userId: 'user-1',
      capabilities: ['desk.write'],
      orgId: TEST_ORG_ID,
      isHostAdmin: false,
    },
    target: { kind: 'agent', agentId: AGENT_ID },
    label: 'Agent',
    benchTitle: 'Bench',
  });
  const settlement = await Promise.race([
    settled,
    new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error('run did not settle')), 2000);
    }),
  ]);
  const runCancelReason = cancelReason;
  await new Promise((resolve) => setTimeout(resolve, 0));
  await coordinator.onModuleDestroy();
  return { settlement, cancelReason: runCancelReason };
}

describe('EvalRunCoordinator case limits', () => {
  test('cancels with budget_exceeded when usage steps exceed maxSteps', async () => {
    const { settlement, cancelReason } = await runLimitGuard({ maxSteps: 1 }, [0.01, 0.01]);
    expect(settlement.status).toBe('cancelled');
    expect(settlement.error?.code).toBe('budget_exceeded');
    expect(settlement.finalText).toBe('partial answer');
    expect(settlement.stats.steps).toBe(2);
    expect(cancelReason).toBe('budget');
  });

  test('cancels with budget_exceeded when cumulative cost exceeds maxCostUsd', async () => {
    const { settlement, cancelReason } = await runLimitGuard({ maxCostUsd: 0.15 }, [0.1, 0.1]);
    expect(settlement.status).toBe('cancelled');
    expect(settlement.error?.code).toBe('budget_exceeded');
    expect(settlement.stats.costUsd).toBeCloseTo(0.2);
    expect(cancelReason).toBe('budget');
  });

  test('does not cancel while usage stays within limits', async () => {
    const { settlement, cancelReason } = await runLimitGuard(
      { maxSteps: 2, maxCostUsd: 1 },
      [0.1, 0.1],
      { type: 'run.completed', finalText: 'done' },
    );
    expect(settlement.status).toBe('completed');
    expect(settlement.finalText).toBe('done');
    expect(cancelReason).toBeNull();
  });
});
