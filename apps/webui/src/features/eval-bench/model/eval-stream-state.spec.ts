import { describe, expect, test } from 'bun:test';
import type { EvalEventFrame } from '@harnesys/contracts';
import { createEvalStreamState, evalStreamReducer, parseEvalChange } from './eval-stream-state';

const BENCH_ID = '11111111-1111-4111-8111-111111111111';
const RUN_ID = '44444444-4444-4444-8444-444444444444';

function runStarted(seq: number): EvalEventFrame {
  return {
    seq,
    benchId: BENCH_ID,
    participantId: '33333333-3333-4333-8333-333333333333',
    runId: RUN_ID,
    at: '2026-12-19T00:00:00.000Z',
    event: { type: 'run.started' },
    runStats: {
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
  };
}

describe('eval stream state', () => {
  test('parses eval bench change frames', () => {
    const change = {
      benchId: BENCH_ID,
      kind: 'run.updated' as const,
      at: '2026-12-19T00:00:00.000Z',
      runId: RUN_ID,
    };
    expect(parseEvalChange(JSON.stringify(change))).toEqual(change);
    expect(parseEvalChange('{"benchId":"missing-kind"}')).toBeNull();
    expect(parseEvalChange('not-json')).toBeNull();
  });

  test('reset clears cursor and transcripts after a bench reset', () => {
    const withFrame = evalStreamReducer(createEvalStreamState(0), {
      type: 'frame',
      frame: runStarted(1),
    });
    expect(withFrame.lastSeq).toBe(1);
    expect(Object.keys(withFrame.runs)).toEqual([RUN_ID]);

    const reset = evalStreamReducer(withFrame, { type: 'reset', seq: 0 });
    expect(reset.lastSeq).toBe(0);
    expect(reset.runs).toEqual({});
    expect(reset.pending.size).toBe(0);
  });
});
