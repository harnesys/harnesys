import { describe, expect, test } from 'bun:test';
import {
  type EvalBench,
  EvalBenchSchema,
  EvalParticipantSchema,
  EvalRunSchema,
} from '@harnesys/contracts';
import { resolveEffectiveEvalMemoryPolicy } from '../../domain/eval/eval-memory-isolation.ts';
import { runStartRequestOf } from './eval-snapshot.ts';

const ORG_ID = 'org-1';
const BENCH_ID = '11111111-1111-4111-8111-111111111111';
const PARTICIPANT_ID = '22222222-2222-4222-8222-222222222222';
const RUN_ID = '33333333-3333-4333-8333-333333333333';
const AGENT_ID = '44444444-4444-4444-8444-444444444444';

function benchWithMemory(
  suiteMemory: 'shared' | 'ephemeral' | undefined,
  caseMemory: 'shared' | 'ephemeral' | undefined,
): EvalBench {
  return EvalBenchSchema.parse({
    id: BENCH_ID,
    orgId: ORG_ID,
    title: 'Memory bench',
    prompt: 'Bench fallback prompt',
    status: 'draft',
    nextEventSeq: 0,
    verdict: { outcome: 'pending', winnerParticipantId: null, notes: '', updatedAt: null },
    createdByUserId: 'user-1',
    createdAt: '2026-12-19T00:00:00.000Z',
    updatedAt: '2026-12-19T00:00:00.000Z',
    completedAt: null,
    suite: {
      suiteKey: 'memory',
      suiteId: null,
      version: 1,
      hash: `v1:${'a'.repeat(64)}`,
      definition: {
        schemaVersion: 1,
        name: 'Memory suite',
        description: '',
        tags: [],
        defaultRepeats: 1,
        scoring: { passRule: 'all_required', precedence: ['human', 'checker', 'judge'] },
        requirements: {},
        ...(suiteMemory === undefined ? {} : { memory: suiteMemory }),
        cases: [
          {
            id: 'c1',
            title: 'Case',
            prompt: 'Do the task',
            workspace: { kind: 'none' },
            ...(caseMemory === undefined ? {} : { memory: caseMemory }),
            criteria: [],
            tags: [],
          },
        ],
      },
    },
  });
}

function requestMemoryOf(bench: EvalBench): 'shared' | 'ephemeral' | undefined {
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
    prompt: 'Do the task',
    caseId: 'c1',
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
  return request.memory;
}

describe('eval memory isolation policy', () => {
  test('case memory overrides suite memory and defaults to shared', () => {
    expect(resolveEffectiveEvalMemoryPolicy(null, null)).toBe('shared');
    expect(resolveEffectiveEvalMemoryPolicy({ definition: {} }, {})).toBe('shared');
    expect(resolveEffectiveEvalMemoryPolicy({ definition: { memory: 'ephemeral' } }, {})).toBe(
      'ephemeral',
    );
    expect(
      resolveEffectiveEvalMemoryPolicy(
        { definition: { memory: 'ephemeral' } },
        { memory: 'shared' },
      ),
    ).toBe('shared');
    expect(
      resolveEffectiveEvalMemoryPolicy(
        { definition: { memory: 'shared' } },
        { memory: 'ephemeral' },
      ),
    ).toBe('ephemeral');
  });

  test('runStartRequestOf propagates suite default and case override', () => {
    expect(requestMemoryOf(benchWithMemory(undefined, undefined))).toBe('shared');
    expect(requestMemoryOf(benchWithMemory('ephemeral', undefined))).toBe('ephemeral');
    expect(requestMemoryOf(benchWithMemory('ephemeral', 'shared'))).toBe('shared');
    expect(requestMemoryOf(benchWithMemory('shared', 'ephemeral'))).toBe('ephemeral');
  });
});
