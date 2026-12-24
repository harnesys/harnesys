import { describe, expect, test } from 'bun:test';
import type { EvalEventFrame, EvalStreamEvent, EvalTrialTrace } from '@harnesys/contracts';
import { compactTrialTrace } from './eval-lab-tools.trace.mapping.ts';

const BENCH_ID = '11111111-1111-4111-8111-111111111111';
const PARTICIPANT_ID = '22222222-2222-4222-8222-222222222222';
const RUN_ID = '33333333-3333-4333-8333-333333333333';

function frame(seq: number, event: EvalStreamEvent): EvalEventFrame {
  return {
    seq,
    benchId: BENCH_ID,
    participantId: PARTICIPANT_ID,
    runId: RUN_ID,
    at: `2026-12-24T10:00:0${seq}.000Z`,
    event,
    runStats: {
      wallTimeMs: 0,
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
  };
}

function traceOf(events: EvalEventFrame[]): EvalTrialTrace {
  return {
    trial: {
      id: '44444444-4444-4444-8444-444444444444',
      participantId: PARTICIPANT_ID,
      caseId: 'case-1',
      repeatIndex: 1,
      createdAt: '2026-12-24T10:00:00.000Z',
      latestRun: null,
      runCount: 1,
    },
    run: null,
    scores: { passed: true, score: 1, pending: false, criteria: [] },
    diagnosis: {
      taxonomy: [],
      hints: [],
      timeline: {
        phases: [],
        totalEvents: events.length,
        steps: 0,
        wallTimeMs: 0,
        toolCalls: 1,
        toolErrors: 0,
      },
    },
    events,
    toolCalls: [
      {
        toolCallId: 'call-1',
        name: 'memory_search',
        startedSeq: 2,
        completedSeq: 3,
        at: '2026-12-24T10:00:02.000Z',
        args: { query: 'rules' },
        ok: true,
        result: { matches: [] },
        error: null,
      },
    ],
    memoryNotes: [
      {
        seq: 1,
        at: '2026-12-24T10:00:01.000Z',
        kind: 'memory_semantic',
        tag: 'memory-semantic',
        facts: ['- deploy: staging first'],
        text: '<memory-semantic>\n- deploy: staging first\n</memory-semantic>',
        hash: 'abc123',
        supersedes: false,
      },
    ],
    artifacts: [],
    pagination: { fromSeq: 0, limit: 50, hasMore: false, nextFromSeq: null },
  } as EvalTrialTrace;
}

describe('compactTrialTrace', () => {
  test('filters reasoning deltas and exposes tool calls and memory notes', () => {
    const trace = traceOf([
      frame(1, {
        type: 'context',
        kind: 'memory_semantic',
        text: '<memory-semantic>\n- deploy: staging first\n</memory-semantic>',
        hash: 'abc123',
      }),
      frame(2, {
        type: 'tool.started',
        toolCallId: 'call-1',
        name: 'memory_search',
        input: { query: 'rules' },
      }),
      frame(3, {
        type: 'tool.completed',
        toolCallId: 'call-1',
        name: 'memory_search',
        ok: true,
        output: { matches: [] },
      }),
      frame(4, { type: 'reasoning.delta', text: 'long reasoning token '.repeat(50) }),
      frame(5, { type: 'text.delta', text: 'done' }),
    ]);
    const result = compactTrialTrace(trace, 'variant-1', []);
    expect(result.events.map((event) => event.type)).toEqual([
      'context',
      'tool.started',
      'tool.completed',
      'text.delta',
    ]);
    expect(result.events[1]).toMatchObject({
      type: 'tool.started',
      toolName: 'memory_search',
      args: { query: 'rules' },
    });
    expect(result.events[2]).toMatchObject({
      type: 'tool.completed',
      toolName: 'memory_search',
      ok: true,
      result: { matches: [] },
    });
    expect(result.events[0]).toMatchObject({
      type: 'context',
      code: 'memory_semantic',
    });
    expect(result.toolCalls).toEqual([
      {
        toolCallId: 'call-1',
        name: 'memory_search',
        startedSeq: 2,
        completedSeq: 3,
        at: '2026-12-24T10:00:02.000Z',
        args: { query: 'rules' },
        ok: true,
        result: { matches: [] },
        error: null,
      },
    ]);
    expect(result.memoryNotes).toHaveLength(1);
    expect(result.memoryNotes[0]?.facts).toEqual(['- deploy: staging first']);
    expect(result.trial.variantId).toBe('variant-1');
  });
});
