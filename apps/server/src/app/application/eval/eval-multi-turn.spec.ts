import { describe, expect, test } from 'bun:test';
import {
  EvalBenchSchema,
  EvalParticipantSchema,
  EvalRunSchema,
  type EvalTurn,
} from '@harnesys/contracts';
import { casesOfBench } from '../../infra/eval/eval-bench.store.trial-shared.ts';
import { resolveBenchCase } from './eval-score.helpers.ts';
import { runStartRequestOf } from './eval-snapshot.ts';

const ORG_ID = 'org-1';
const BENCH_ID = '11111111-1111-4111-8111-111111111111';
const PARTICIPANT_ID = '22222222-2222-4222-8222-222222222222';
const RUN_ID = '33333333-3333-4333-8333-333333333333';
const AGENT_ID = '44444444-4444-4444-8444-444444444444';
const TURNS: EvalTurn[] = [
  { role: 'user', text: 'first question' },
  { role: 'user', text: 'follow up' },
];

function benchWithTurns() {
  return EvalBenchSchema.parse({
    id: BENCH_ID,
    orgId: ORG_ID,
    title: 'Turns bench',
    prompt: 'Bench fallback prompt',
    status: 'draft',
    nextEventSeq: 0,
    verdict: { outcome: 'pending', winnerParticipantId: null, notes: '', updatedAt: null },
    createdByUserId: 'user-1',
    createdAt: '2026-12-19T00:00:00.000Z',
    updatedAt: '2026-12-19T00:00:00.000Z',
    completedAt: null,
    suite: {
      suiteKey: 'turns',
      suiteId: null,
      version: 1,
      hash: `v1:${'a'.repeat(64)}`,
      definition: {
        schemaVersion: 1,
        name: 'Turns suite',
        description: '',
        tags: [],
        defaultRepeats: 1,
        scoring: { passRule: 'all_required', precedence: ['human', 'checker', 'judge'] },
        requirements: {},
        cases: [
          {
            id: 'multi',
            title: 'Multi-turn',
            turns: TURNS,
            workspace: { kind: 'none' },
            limits: { maxSteps: 3, maxCostUsd: 0.5, maxWallTimeMs: 5000 },
            criteria: [],
            tags: [],
          },
        ],
      },
    },
  });
}

describe('multi-turn case adaptation', () => {
  test('casesOfBench resolves turns and derived prompt for turns-only cases', () => {
    const cases = casesOfBench(benchWithTurns());
    expect(cases).toHaveLength(1);
    expect(cases[0]?.turns).toEqual(TURNS);
    expect(cases[0]?.prompt).toBe('first question\n\nfollow up');
    expect(cases[0]?.limits).toEqual({ maxSteps: 3, maxCostUsd: 0.5, maxWallTimeMs: 5000 });
  });

  test('resolveBenchCase exposes turns and prompt text for grading', () => {
    const resolved = resolveBenchCase(benchWithTurns(), 'multi');
    expect(resolved?.turns).toEqual(TURNS);
    expect(resolved?.prompt).toBe('first question\n\nfollow up');
  });

  test('runStartRequestOf carries turns and limits from the pinned case', () => {
    const bench = benchWithTurns();
    const participant = EvalParticipantSchema.parse({
      id: PARTICIPANT_ID,
      orgId: ORG_ID,
      benchId: BENCH_ID,
      position: 0,
      target: { kind: 'agent', agentId: AGENT_ID },
      label: 'Agent',
      createdAt: '2026-12-19T00:00:00.000Z',
    });
    const run = EvalRunSchema.parse({
      id: RUN_ID,
      orgId: ORG_ID,
      benchId: BENCH_ID,
      participantId: PARTICIPANT_ID,
      attempt: 1,
      status: 'pending',
      prompt: 'stored prompt',
      caseId: 'multi',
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
    });
    const principal = {
      kind: 'user' as const,
      userId: 'user-1',
      capabilities: ['desk.write'],
      orgId: ORG_ID,
      isHostAdmin: false,
    };
    const request = runStartRequestOf(
      { bench, participants: [participant], runs: [run], lastEventSeq: 0 },
      RUN_ID,
      principal,
    );
    expect(request.turns).toEqual(TURNS);
    expect(request.prompt).toBe('first question\n\nfollow up');
    expect(request.limits).toEqual({ maxSteps: 3, maxCostUsd: 0.5, maxWallTimeMs: 5000 });
    expect(request.timeoutMs).toBe(5000);
  });

  test('legacy single-prompt cases resolve to one user turn', () => {
    const cases = casesOfBench({
      ...benchWithTurns(),
      suite: null,
    });
    expect(cases[0]?.turns).toEqual([{ role: 'user', text: 'Bench fallback prompt' }]);
    expect(cases[0]?.prompt).toBe('Bench fallback prompt');
  });
});
