import { describe, expect, test } from 'bun:test';
import { Logger } from '@harnesys/brix';
import type { EvalBenchChange, EvalEventFrame } from '@harnesys/contracts';
import { buildEvalBenchChange } from '../../domain/eval/eval-bench-change.ts';
import { emptyEvalRunStats } from '../../domain/eval/eval-stats.ts';
import { streamEvalSse } from './eval-bench-sse.ts';

const BENCH_ID = '11111111-1111-4111-8111-111111111111';

async function* one<T>(value: T): AsyncIterable<T> {
  yield value;
}

class NullLogger extends Logger {
  child(): Logger {
    return this;
  }
  info(): void {}
  debug(): void {}
  warn(): void {}
  error(): void {}
}

function frame(): EvalEventFrame {
  return {
    seq: 1,
    benchId: BENCH_ID,
    participantId: '33333333-3333-4333-8333-333333333333',
    runId: '44444444-4444-4444-8444-444444444444',
    at: '2026-12-19T00:00:00.000Z',
    event: { type: 'run.started' },
    runStats: emptyEvalRunStats(),
  };
}

describe('streamEvalSse', () => {
  test('writes run events with ids and bench changes without ids', async () => {
    const change = buildEvalBenchChange(BENCH_ID, 'run.updated');
    const response = streamEvalSse(
      BENCH_ID,
      one(frame()),
      new AbortController().signal,
      new NullLogger(),
      one<EvalBenchChange>(change),
    );

    const text = await response.text();

    expect(text).toContain(`id: 1\nevent: eval.event\ndata: ${JSON.stringify(frame())}`);
    expect(text).toContain(`event: eval.change\ndata: ${JSON.stringify(change)}`);
    expect(text).not.toContain('id: undefined');
  });
});
