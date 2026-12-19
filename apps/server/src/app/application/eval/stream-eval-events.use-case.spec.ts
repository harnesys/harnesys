import { describe, expect, test } from 'bun:test';
import type { EvalEventFrame } from '@harnesys/contracts';
import type { EvalBenchAggregate } from '../../domain/eval/eval-bench.ts';
import type { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import { emptyEvalRunStats } from '../../domain/eval/eval-stats.ts';
import { EvalEventHub } from '../../infra/eval/eval-event-hub.ts';
import {
  evalBenchAggregate,
  StubEvalRepository,
  TEST_BENCH_ID,
  TEST_ORG_ID,
} from './eval-test.fixtures.ts';
import { StreamEvalEventsUseCase } from './stream-eval-events.use-case.ts';

function frame(seq: number): EvalEventFrame {
  return {
    seq,
    benchId: TEST_BENCH_ID,
    participantId: '33333333-3333-4333-8333-333333333333',
    runId: '44444444-4444-4444-8444-444444444444',
    at: '2026-12-19T00:00:00.000Z',
    event: { type: 'run.started' },
    runStats: emptyEvalRunStats(),
  };
}

class FakeRepository extends StubEvalRepository {
  constructor(private readonly events: EvalEventFrame[]) {
    super();
  }

  override async getBenchAggregate(): Promise<EvalBenchAggregate | null> {
    return evalBenchAggregate(this.events.length);
  }

  override async listEventsAfter(
    _orgId: string,
    _benchId: string,
    afterSeq: number,
    limit: number,
  ): Promise<EvalEventFrame[]> {
    return this.events.filter((item) => item.seq > afterSeq).slice(0, limit);
  }
}

const repository = (events: EvalEventFrame[]): EvalRepositoryPort => new FakeRepository(events);

describe('StreamEvalEventsUseCase', () => {
  test('replays from the start when the cursor is ahead after a bench reset', async () => {
    const events = [frame(1), frame(2)];
    const useCase = new StreamEvalEventsUseCase(repository(events), new EvalEventHub());
    const controller = new AbortController();
    const iterable = await useCase.execute({
      orgId: TEST_ORG_ID,
      benchId: TEST_BENCH_ID,
      fromSeq: 99,
      signal: controller.signal,
    });
    const iterator = iterable[Symbol.asyncIterator]();

    const first = await iterator.next();
    expect(first.done).toBe(false);
    expect(first.value).toEqual(events[0]);
    const second = await iterator.next();
    expect(second.done).toBe(false);
    expect(second.value).toEqual(events[1]);

    controller.abort();
    const ended = await iterator.next();
    expect(ended.done).toBe(true);
  });

  test('still respects an in-range cursor', async () => {
    const events = [frame(1), frame(2), frame(3)];
    const useCase = new StreamEvalEventsUseCase(repository(events), new EvalEventHub());
    const controller = new AbortController();
    const iterable = await useCase.execute({
      orgId: TEST_ORG_ID,
      benchId: TEST_BENCH_ID,
      fromSeq: 1,
      signal: controller.signal,
    });
    const iterator = iterable[Symbol.asyncIterator]();

    const first = await iterator.next();
    expect(first.done).toBe(false);
    expect(first.value).toEqual(events[1]);
    const second = await iterator.next();
    expect(second.done).toBe(false);
    expect(second.value).toEqual(events[2]);

    controller.abort();
    const ended = await iterator.next();
    expect(ended.done).toBe(true);
  });
});
