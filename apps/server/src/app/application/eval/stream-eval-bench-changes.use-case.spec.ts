import { describe, expect, test } from 'bun:test';
import { EvalBenchNotFound } from '../../domain/eval/eval.error.ts';
import type { EvalBenchAggregate } from '../../domain/eval/eval-bench.ts';
import { buildEvalBenchChange } from '../../domain/eval/eval-bench-change.ts';
import type { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import { EvalEventHub } from '../../infra/eval/eval-event-hub.ts';
import {
  evalBenchAggregate,
  StubEvalRepository,
  TEST_BENCH_ID,
  TEST_ORG_ID,
} from './eval-test.fixtures.ts';
import { StreamEvalBenchChangesUseCase } from './stream-eval-bench-changes.use-case.ts';

class FakeRepository extends StubEvalRepository {
  constructor(private readonly exists: boolean) {
    super();
  }

  override async getBenchAggregate(): Promise<EvalBenchAggregate | null> {
    return this.exists ? evalBenchAggregate(0) : null;
  }
}

const repository = (exists: boolean): EvalRepositoryPort => new FakeRepository(exists);

describe('StreamEvalBenchChangesUseCase', () => {
  test('rejects a missing bench', async () => {
    const useCase = new StreamEvalBenchChangesUseCase(repository(false), new EvalEventHub());
    const controller = new AbortController();
    await expect(
      useCase.execute({ orgId: TEST_ORG_ID, benchId: TEST_BENCH_ID, signal: controller.signal }),
    ).rejects.toBeInstanceOf(EvalBenchNotFound);
  });

  test('yields published bench changes and stops on abort', async () => {
    const hub = new EvalEventHub();
    const useCase = new StreamEvalBenchChangesUseCase(repository(true), hub);
    const controller = new AbortController();
    const iterable = await useCase.execute({
      orgId: TEST_ORG_ID,
      benchId: TEST_BENCH_ID,
      signal: controller.signal,
    });
    const iterator = iterable[Symbol.asyncIterator]();

    const first = buildEvalBenchChange(TEST_BENCH_ID, 'bench.updated');
    const second = buildEvalBenchChange(TEST_BENCH_ID, 'run.updated', {
      runId: '44444444-4444-4444-8444-444444444444',
    });
    const pending = iterator.next();
    hub.publishChange(TEST_ORG_ID, TEST_BENCH_ID, first);
    expect(await pending).toEqual({ done: false, value: first });

    hub.publishChange(TEST_ORG_ID, TEST_BENCH_ID, second);
    expect(await iterator.next()).toEqual({ done: false, value: second });

    controller.abort();
    expect(await iterator.next()).toEqual({ done: true, value: undefined });
  });
});
